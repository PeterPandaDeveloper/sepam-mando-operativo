import sqlite3
import hashlib
import json
import os
import uuid
import time
from datetime import datetime
from typing import Dict, Any
from security import hash_password

DEFAULT_DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "sepam.db")


def get_db_path() -> str:
    return os.getenv("SEPAM_DB_PATH", DEFAULT_DB_PATH)


def get_connection():
    conn = sqlite3.connect(get_db_path(), timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA synchronous = NORMAL;")
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def _columnas_tabla(cursor: sqlite3.Cursor, tabla: str) -> set[str]:
    cursor.execute(f"PRAGMA table_info({tabla});")
    return {row[1] for row in cursor.fetchall()}


def obtener_evento_activo_id(cursor: sqlite3.Cursor) -> str:
    cursor.execute("SELECT id FROM eventos WHERE estado = 'ACTIVO' ORDER BY creado_en DESC LIMIT 1;")
    row = cursor.fetchone()
    if row:
        return row[0]
    cursor.execute("SELECT id FROM eventos ORDER BY creado_en DESC LIMIT 1;")
    row2 = cursor.fetchone()
    return row2[0] if row2 else "evt-001"


def init_db():
    conn = get_connection()
    cursor = conn.cursor()

    # 1. Tabla Multi-Evento (Historial + Evento Activo aislado)
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS eventos (
        id TEXT PRIMARY KEY,
        nombre TEXT NOT NULL,
        tipo TEXT NOT NULL,
        ciudad TEXT NOT NULL,
        lugar TEXT NOT NULL,
        fecha TEXT NOT NULL,
        horario TEXT NOT NULL,
        riesgo TEXT NOT NULL,
        aforo_estimado INTEGER NOT NULL,
        estado TEXT NOT NULL DEFAULT 'ACTIVO', -- ACTIVO | CERRADO
        creado_en TEXT NOT NULL
    );
    """)

    # Tabla legacy 'evento' mantenida sincronizada por retrocompatibilidad
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS evento (
        id TEXT PRIMARY KEY,
        nombre TEXT NOT NULL,
        tipo TEXT NOT NULL,
        ciudad TEXT NOT NULL,
        lugar TEXT NOT NULL,
        fecha TEXT NOT NULL,
        horario TEXT NOT NULL,
        riesgo TEXT NOT NULL,
        aforo_estimado INTEGER NOT NULL
    );
    """)

    # 2. Tabla de Atenciones con aislamiento por evento_id y control de concurrencia optimista (version)
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS atenciones (
        id TEXT PRIMARY KEY,
        codigo TEXT NOT NULL,
        evento_id TEXT NOT NULL DEFAULT 'evt-001',
        timestamp TEXT NOT NULL,
        fecha TEXT NOT NULL,
        sector_id TEXT,
        sector_nombre TEXT,
        paramedico_id TEXT,
        paramedico_nombre TEXT,
        triage_color TEXT NOT NULL,
        paciente_nombre TEXT,
        paciente_edad INTEGER,
        paciente_genero TEXT,
        motivo TEXT,
        derivacion TEXT,
        ambulancia_codigo TEXT,
        hospital TEXT,
        detalles_json TEXT,
        version INTEGER NOT NULL DEFAULT 1
    );
    """)

    # Migración idempotente para bases existentes en producción
    cols_atenciones = _columnas_tabla(cursor, "atenciones")
    if "evento_id" not in cols_atenciones:
        cursor.execute("ALTER TABLE atenciones ADD COLUMN evento_id TEXT NOT NULL DEFAULT 'evt-001';")
    if "version" not in cols_atenciones:
        cursor.execute("ALTER TABLE atenciones ADD COLUMN version INTEGER NOT NULL DEFAULT 1;")

    cursor.execute("CREATE INDEX IF NOT EXISTS idx_atenciones_evento ON atenciones(evento_id);")

    # 3. Tabla de Logs de Auditoría Corporativa con Cadena de Integridad SHA-256
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS logs_auditoria (
        id TEXT PRIMARY KEY,
        timestamp TEXT NOT NULL,
        fecha TEXT NOT NULL,
        usuario TEXT NOT NULL,
        nombre_usuario TEXT NOT NULL,
        rol TEXT NOT NULL,
        modulo TEXT NOT NULL DEFAULT 'SISTEMA',
        severidad TEXT NOT NULL DEFAULT 'INFO',
        accion TEXT NOT NULL,
        detalles TEXT NOT NULL,
        dispositivo TEXT NOT NULL,
        ip_origen TEXT DEFAULT '',
        evento_id TEXT DEFAULT '',
        hash_integridad TEXT DEFAULT ''
    );
    """)

    cols_logs = _columnas_tabla(cursor, "logs_auditoria")
    if "modulo" not in cols_logs:
        cursor.execute("ALTER TABLE logs_auditoria ADD COLUMN modulo TEXT NOT NULL DEFAULT 'SISTEMA';")
    if "severidad" not in cols_logs:
        cursor.execute("ALTER TABLE logs_auditoria ADD COLUMN severidad TEXT NOT NULL DEFAULT 'INFO';")
    if "ip_origen" not in cols_logs:
        cursor.execute("ALTER TABLE logs_auditoria ADD COLUMN ip_origen TEXT DEFAULT '';")
    if "evento_id" not in cols_logs:
        cursor.execute("ALTER TABLE logs_auditoria ADD COLUMN evento_id TEXT DEFAULT '';")
    if "hash_integridad" not in cols_logs:
        cursor.execute("ALTER TABLE logs_auditoria ADD COLUMN hash_integridad TEXT DEFAULT '';")

    # 3b. Tabla de Pases QR Plug & Play para Auto-Enrolamiento de Brigadistas
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS tokens_enrolamiento (
        token TEXT PRIMARY KEY,
        evento_id TEXT NOT NULL,
        creado_por TEXT NOT NULL,
        creado_en TEXT NOT NULL,
        expira_ts INTEGER NOT NULL,
        usos INTEGER NOT NULL DEFAULT 0,
        activo INTEGER NOT NULL DEFAULT 1
    );
    """)

    # 4. Tabla de Claves de Acceso Temporal (Telegram 2h)
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS claves_acceso (
        id TEXT PRIMARY KEY,
        clave TEXT UNIQUE NOT NULL,
        creada_en TEXT NOT NULL,
        expira_en TEXT NOT NULL,
        duracion_segundos INTEGER NOT NULL,
        generada_por TEXT NOT NULL,
        estado TEXT NOT NULL DEFAULT 'ACTIVA'
    );
    """)

    # 5. Configuración Visual Power BI
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS configuracion_ui (
        id TEXT PRIMARY KEY,
        config_json TEXT NOT NULL,
        actualizado_en TEXT NOT NULL,
        actualizado_por TEXT NOT NULL
    );
    """)

    # 6. Sectores Operativos
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS sectores (
        id TEXT PRIMARY KEY,
        codigo TEXT NOT NULL,
        nombre TEXT NOT NULL,
        capacidad_personal INTEGER NOT NULL DEFAULT 4
    );
    """)

    # 7. Puestos Médicos Avanzados (ACV)
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS acvs (
        id TEXT PRIMARY KEY,
        codigo TEXT NOT NULL,
        nombre TEXT NOT NULL,
        ubicacion TEXT NOT NULL,
        encargado TEXT NOT NULL,
        capacidad_camillas INTEGER NOT NULL DEFAULT 6,
        activo INTEGER NOT NULL DEFAULT 1
    );
    """)

    # 8. Flota Móvil de Ambulancias
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS ambulancias (
        id TEXT PRIMARY KEY,
        codigo TEXT NOT NULL,
        placa TEXT NOT NULL,
        tipo TEXT NOT NULL,
        paramedico_responsable TEXT NOT NULL,
        conductor TEXT,
        estado TEXT NOT NULL DEFAULT 'DISPONIBLE',
        hospital_actual TEXT,
        activo INTEGER NOT NULL DEFAULT 1
    );
    """)

    # 9. Personal Operativo con hash criptográfico PBKDF2-SHA256
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS personal (
        id TEXT PRIMARY KEY,
        nombre TEXT NOT NULL,
        usuario TEXT NOT NULL,
        password_temporal TEXT NOT NULL,
        password_hash TEXT,
        rol TEXT NOT NULL,
        sector_actual_id TEXT NOT NULL,
        sector_nombre TEXT NOT NULL,
        estado TEXT NOT NULL DEFAULT 'DISPONIBLE',
        atencion_actual_id TEXT,
        telefono TEXT NOT NULL,
        activo INTEGER NOT NULL DEFAULT 1
    );
    """)

    cols_personal = _columnas_tabla(cursor, "personal")
    if "password_hash" not in cols_personal:
        cursor.execute("ALTER TABLE personal ADD COLUMN password_hash TEXT;")

    # 10. Super Usuarios Maestros con credenciales cifradas PBKDF2-SHA256
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS superusuarios (
        id TEXT PRIMARY KEY,
        nombre TEXT NOT NULL,
        usuario TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        rol TEXT NOT NULL,
        telefono TEXT NOT NULL,
        email TEXT NOT NULL
    );
    """)

    # Triggers SQLite de integridad y auditoría automática
    cursor.execute("""
    CREATE TRIGGER IF NOT EXISTS trg_validar_triage_color
    BEFORE INSERT ON atenciones
    BEGIN
        SELECT
            CASE
                WHEN NEW.triage_color NOT IN ('ROJO', 'AMARILLO', 'VERDE', 'NEGRO') THEN
                    RAISE (ABORT, 'Error de integridad: El color de triaje debe ser ROJO, AMARILLO, VERDE o NEGRO')
            END;
    END;
    """)

    cursor.execute("""
    CREATE TRIGGER IF NOT EXISTS trg_auditoria_atencion_insert
    AFTER INSERT ON atenciones
    BEGIN
        INSERT INTO logs_auditoria (id, timestamp, fecha, usuario, nombre_usuario, rol, accion, detalles, dispositivo)
        VALUES (
            'log-trg-' || lower(hex(randomblob(4))),
            time('now', 'localtime'),
            strftime('%d/%m/%Y', 'now', 'localtime'),
            COALESCE(NULLIF(NEW.paramedico_id, ''), 'sistema'),
            COALESCE(NULLIF(NEW.paramedico_nombre, ''), 'Brigadista'),
            'PARAMEDICO_CAMPO',
            'NUEVA_ATENCION',
            'Atención ' || NEW.codigo || ' registrada. Paciente: ' || COALESCE(NEW.paciente_nombre, 'No identificado') || ' [' || NEW.triage_color || ']',
            'App Móvil / Web'
        );
    END;
    """)

    cursor.execute("""
    CREATE TRIGGER IF NOT EXISTS trg_auditoria_atencion_update
    AFTER UPDATE ON atenciones
    BEGIN
        INSERT INTO logs_auditoria (id, timestamp, fecha, usuario, nombre_usuario, rol, accion, detalles, dispositivo)
        VALUES (
            'log-trg-' || lower(hex(randomblob(4))),
            time('now', 'localtime'),
            strftime('%d/%m/%Y', 'now', 'localtime'),
            COALESCE(NULLIF(NEW.paramedico_id, ''), 'sistema'),
            COALESCE(NULLIF(NEW.paramedico_nombre, ''), 'Mando Operativo'),
            'MANDO_OPERATIVO',
            'CAMBIO_ESTADO_ATENCION',
            'Ficha ' || NEW.codigo || ' (v' || NEW.version || ') actualizada: Triage ' || NEW.triage_color || ', Destino ' || COALESCE(NEW.derivacion, 'ALTA'),
            'SQLite_WAL_Engine'
        );
    END;
    """)

    ahora_iso = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    # Migrar o poblar tabla 'eventos' desde 'evento' legacy
    cursor.execute("SELECT COUNT(*) FROM eventos;")
    if cursor.fetchone()[0] == 0:
        cursor.execute("SELECT * FROM evento LIMIT 1;")
        legacy_ev = cursor.fetchone()
        if legacy_ev:
            cursor.execute("""
                INSERT INTO eventos (id, nombre, tipo, ciudad, lugar, fecha, horario, riesgo, aforo_estimado, estado, creado_en)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVO', ?);
            """, (
                legacy_ev["id"], legacy_ev["nombre"], legacy_ev["tipo"], legacy_ev["ciudad"],
                legacy_ev["lugar"], legacy_ev["fecha"], legacy_ev["horario"],
                legacy_ev["riesgo"], legacy_ev["aforo_estimado"], ahora_iso
            ))
        else:
            cursor.execute("""
                INSERT INTO eventos (id, nombre, tipo, ciudad, lugar, fecha, horario, riesgo, aforo_estimado, estado, creado_en)
                VALUES (
                    'evt-001', 'OPERATIVO MASIVO SEPAM', 'Evento de Concentración Masiva',
                    'QUITO', 'Estadio Olímpico Atahualpa / Explanada',
                    '30 de septiembre de 2026', '16:00 - 23:30', 'Alto', 28000, 'ACTIVO', ?
                );
            """, (ahora_iso,))

    cursor.execute("SELECT COUNT(*) FROM evento;")
    if cursor.fetchone()[0] == 0:
        cursor.execute("SELECT * FROM eventos WHERE estado = 'ACTIVO' LIMIT 1;")
        act_ev = cursor.fetchone()
        if act_ev:
            cursor.execute("""
                INSERT INTO evento (id, nombre, tipo, ciudad, lugar, fecha, horario, riesgo, aforo_estimado)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);
            """, (
                act_ev["id"], act_ev["nombre"], act_ev["tipo"], act_ev["ciudad"],
                act_ev["lugar"], act_ev["fecha"], act_ev["horario"],
                act_ev["riesgo"], act_ev["aforo_estimado"]
            ))

    # Poblar Super Usuarios cifrados si está vacío
    cursor.execute("SELECT COUNT(*) FROM superusuarios;")
    if cursor.fetchone()[0] == 0:
        admins = [
            ('su-1', 'admin1 (Administrador General SEPAM)', 'admin1', hash_password('admin2026*'), 'SUPER_ADMIN', '0990001122', 'admin1@sepamecuador.com'),
            ('su-2', 'Pedro Zavala (Director de Operaciones)', 'pedro.zavala', hash_password('zavala2026*'), 'JEFE_OPERACIONES', '0993334455', 'pedro.zavala@sepamecuador.com'),
            ('su-3', 'Sebastian Zavala (Director Médico)', 'sebastian.zavala', hash_password('zavala2026*'), 'DIRECTOR_MEDICO', '0995556677', 'sebastian.zavala@sepamecuador.com'),
        ]
        cursor.executemany(
            "INSERT INTO superusuarios (id, nombre, usuario, password_hash, rol, telefono, email) VALUES (?, ?, ?, ?, ?, ?, ?);",
            admins
        )

    # Poblar Sectores base
    cursor.execute("SELECT COUNT(*) FROM sectores;")
    if cursor.fetchone()[0] == 0:
        sectores_iniciales = [
            ('sec-a', 'ZONA A', 'ZONA A - GRADAS', 5),
            ('sec-b', 'ZONA B', 'ZONA B - PUERTA Y ACCESOS', 4),
            ('sec-c', 'ZONA C', 'ZONA C - ESCENARIO Y FOSO', 6),
            ('sec-d', 'ZONA D', 'ZONA D - GENERAL Y CANCHA', 5),
        ]
        cursor.executemany(
            "INSERT INTO sectores (id, codigo, nombre, capacidad_personal) VALUES (?, ?, ?, ?);",
            sectores_iniciales
        )

    # Poblar ACVs base
    cursor.execute("SELECT COUNT(*) FROM acvs;")
    if cursor.fetchone()[0] == 0:
        acvs_iniciales = [
            ('acv-1', 'ACV-1', 'ACV 1 - TRIBUNA NORTE (PMA Principal)', 'Túnel Norte, Puerta 3', 'Dr. Josué Andrés (Médico)', 8, 1),
            ('acv-2', 'ACV-2', 'ACV 2 - GENERAL SUR (PMA Secundario)', 'Explanada Sur, Vía Perimetral', 'Lcdo. Marcos Cevallos (Paramédico Avanzado)', 6, 1),
        ]
        cursor.executemany(
            "INSERT INTO acvs (id, codigo, nombre, ubicacion, encargado, capacidad_camillas, activo) VALUES (?, ?, ?, ?, ?, ?, ?);",
            acvs_iniciales
        )

    # Poblar Ambulancias base
    cursor.execute("SELECT COUNT(*) FROM ambulancias;")
    if cursor.fetchone()[0] == 0:
        ambulancias_iniciales = [
            ('amb-1', 'ALFA-01', 'PBA-4501', 'Soporte Vital Avanzado', 'Paramed. Carlos Mendoza', 'Sgto. Byron Toapanta', 'DISPONIBLE', '', 1),
            ('amb-2', 'BRAVO-02', 'PBA-8922', 'Soporte Vital Básico', 'Paramed. Diana Morales', 'Cabo Luis Villacís', 'DISPONIBLE', '', 1),
        ]
        cursor.executemany(
            "INSERT INTO ambulancias (id, codigo, placa, tipo, paramedico_responsable, conductor, estado, hospital_actual, activo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);",
            ambulancias_iniciales
        )

    # Poblar Personal base con hash PBKDF2-SHA256
    cursor.execute("SELECT COUNT(*) FROM personal;")
    if cursor.fetchone()[0] == 0:
        raw_personal = [
            ('param-1', 'Zuleyka Lara', 'param01', 'sepam01*', 'PARAMEDICO_CAMPO', 'sec-b', 'ZONA B - PUERTA Y ACCESOS', '0991112201'),
            ('param-2', 'Aldahir Lara', 'param02', 'sepam02*', 'PARAMEDICO_CAMPO', 'sec-a', 'ZONA A - GRADAS', '0991112202'),
            ('param-3', 'Carlos Mendoza', 'param03', 'sepam03*', 'PARAMEDICO_AMBULANCIA', 'sec-c', 'ZONA C - ESCENARIO Y FOSO', '0991112203'),
            ('param-4', 'Diana Morales', 'param04', 'sepam04*', 'PARAMEDICO_AMBULANCIA', 'sec-c', 'ZONA C - ESCENARIO Y FOSO', '0991112204'),
            ('param-5', 'Bryan Cajas', 'param05', 'sepam05*', 'PARAMEDICO_CAMPO', 'sec-a', 'ZONA A - GRADAS', '0991112205'),
            ('param-6', 'Estefanía Quishpe', 'param06', 'sepam06*', 'PARAMEDICO_CAMPO', 'sec-a', 'ZONA A - GRADAS', '0991112206'),
            ('param-7', 'Mateo Guanoluisa', 'param07', 'sepam07*', 'PARAMEDICO_CAMPO', 'sec-b', 'ZONA B - PUERTA Y ACCESOS', '0991112207'),
            ('param-8', 'Gabriela Tipán', 'param08', 'sepam08*', 'PARAMEDICO_CAMPO', 'sec-c', 'ZONA C - ESCENARIO Y FOSO', '0991112208'),
            ('param-9', 'Kevin Sornoza', 'param09', 'sepam09*', 'PARAMEDICO_CAMPO', 'sec-d', 'ZONA D - GENERAL Y CANCHA', '0991112209'),
            ('param-10', 'Valeria Chimbo', 'param10', 'sepam10*', 'PARAMEDICO_CAMPO', 'sec-d', 'ZONA D - GENERAL Y CANCHA', '0991112210'),
            ('param-11', 'Javier Paucar', 'param11', 'sepam11*', 'PARAMEDICO_CAMPO', 'sec-d', 'ZONA D - GENERAL Y CANCHA', '0991112211'),
            ('param-12', 'Lorena Moncayo', 'param12', 'sepam12*', 'PARAMEDICO_CAMPO', 'sec-d', 'ZONA D - GENERAL Y CANCHA', '0991112212'),
            ('param-13', 'Paulina Barreno', 'param13', 'sepam13*', 'PARAMEDICO_ACV', 'sec-c', 'ACV-1 TRIBUNA NORTE', '0991112213'),
            ('param-14', 'David Chiluisa', 'param14', 'sepam14*', 'PARAMEDICO_ACV', 'sec-c', 'ACV-2 GENERAL SUR', '0991112214'),
            ('param-15', 'Evelyn Sarzosa', 'param15', 'sepam15*', 'PARAMEDICO_CAMPO', 'sec-a', 'ZONA A - GRADAS', '0991112215'),
            ('param-16', 'Santiago Benalcázar', 'param16', 'sepam16*', 'PARAMEDICO_CAMPO', 'sec-b', 'ZONA B - PUERTA Y ACCESOS', '0991112216'),
            ('param-17', 'Camila Villalba', 'param17', 'sepam17*', 'PARAMEDICO_CAMPO', 'sec-c', 'ZONA C - ESCENARIO Y FOSO', '0991112217'),
            ('param-18', 'Diego Pillajo', 'param18', 'sepam18*', 'PARAMEDICO_CAMPO', 'sec-d', 'ZONA D - GENERAL Y CANCHA', '0991112218'),
            ('param-19', 'Tatiana Galarza', 'param19', 'sepam19*', 'PARAMEDICO_CAMPO', 'sec-b', 'ZONA B - PUERTA Y ACCESOS', '0991112219'),
            ('param-20', 'Andrés Alomoto', 'param20', 'sepam20*', 'PARAMEDICO_CAMPO', 'sec-a', 'ZONA A - GRADAS', '0991112220'),
        ]
        personal_hashed = [
            (pid, nom, usr, "•" * 8, hash_password(pwd), rol, sid, snom, 'DISPONIBLE', None, tel, 1)
            for (pid, nom, usr, pwd, rol, sid, snom, tel) in raw_personal
        ]
        cursor.executemany(
            """INSERT INTO personal (
                id, nombre, usuario, password_temporal, password_hash, rol,
                sector_actual_id, sector_nombre, estado, atencion_actual_id, telefono, activo
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);""",
            personal_hashed
        )
    else:
        # Migrar contraseñas en texto plano existentes a PBKDF2-SHA256 sin perder acceso
        cursor.execute("SELECT id, password_temporal, password_hash FROM personal WHERE password_hash IS NULL OR password_hash = '';")
        for row in cursor.fetchall():
            plain = row["password_temporal"] or "sepam2026*"
            cursor.execute(
                "UPDATE personal SET password_hash = ?, password_temporal = '••••••••' WHERE id = ?;",
                (hash_password(plain), row["id"])
            )

    conn.commit()
    conn.close()


def registrar_auditoria(
    usuario: str,
    nombre_usuario: str,
    rol: str,
    accion: str,
    detalles: str,
    modulo: str = "SISTEMA",
    severidad: str = "INFO",
    dispositivo: str = "Web PMU",
    ip_origen: str = "",
    evento_id: str = ""
) -> Dict[str, str]:
    """
    Registra un evento en la bitácora corporativa encadenando un hash criptográfico SHA-256
    sobre el último registro previo para garantizar trazabilidad inmutable (Compliance 10/10).
    """
    ahora = datetime.now()
    ts_str = ahora.strftime("%H:%M:%S")
    fecha_str = ahora.strftime("%d/%m/%Y")
    log_id = f"log-{int(time.time() * 1000)}-{uuid.uuid4().hex[:4]}"

    conn = get_connection()
    c = conn.cursor()
    ev_actual = evento_id or obtener_evento_activo_id(c)
    c.execute("SELECT hash_integridad FROM logs_auditoria WHERE hash_integridad != '' ORDER BY rowid DESC LIMIT 1;")
    prev = c.fetchone()
    prev_hash = prev[0] if prev and prev[0] else "GENESIS-SEPAM-ECUADOR"

    semilla = f"{prev_hash}|{ts_str}|{fecha_str}|{usuario}|{rol}|{modulo}|{severidad}|{accion}|{detalles}"
    nuevo_hash = hashlib.sha256(semilla.encode("utf-8")).hexdigest()

    c.execute("""
        INSERT INTO logs_auditoria (
            id, timestamp, fecha, usuario, nombre_usuario, rol,
            modulo, severidad, accion, detalles, dispositivo, ip_origen, evento_id, hash_integridad
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
    """, (
        log_id, ts_str, fecha_str, usuario, nombre_usuario, rol,
        modulo.upper(), severidad.upper(), accion.upper(), detalles,
        dispositivo, ip_origen, ev_actual, nuevo_hash
    ))
    conn.commit()
    conn.close()
    return {"id": log_id, "hash_integridad": nuevo_hash}


def verificar_integridad_auditoria() -> Dict[str, Any]:
    """Recorre los registros con cadena SHA-256 y certifica si no han sido alterados."""
    conn = get_connection()
    c = conn.cursor()
    c.execute("""
        SELECT id, timestamp, fecha, usuario, rol, modulo, severidad, accion, detalles, hash_integridad
        FROM logs_auditoria
        WHERE hash_integridad IS NOT NULL AND hash_integridad != ''
        ORDER BY rowid ASC;
    """)
    filas = c.fetchall()
    conn.close()

    prev_hash = "GENESIS-SEPAM-ECUADOR"
    verificados = 0
    for r in filas:
        esperado = hashlib.sha256(
            f"{prev_hash}|{r['timestamp']}|{r['fecha']}|{r['usuario']}|{r['rol']}|{r['modulo']}|{r['severidad']}|{r['accion']}|{r['detalles']}".encode("utf-8")
        ).hexdigest()
        if esperado != r["hash_integridad"]:
            return {
                "integra": False,
                "registros_encadenados": len(filas),
                "verificados_ok": verificados,
                "registro_alterado_id": r["id"]
            }
        prev_hash = r["hash_integridad"]
        verificados += 1

    return {
        "integra": True,
        "algoritmo": "SHA-256 Chained Ledger",
        "registros_encadenados": verificados,
        "ultimo_hash": prev_hash[:16] + "..." if verificados > 0 else "GENESIS"
    }


# Exponer DB_PATH por compatibilidad
DB_PATH = get_db_path()

if __name__ == "__main__":
    init_db()
    print(f"Base de datos SQLite v5.0 inicializada en: {get_db_path()}")
