import sqlite3
import json
import os
from datetime import datetime

DB_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "sepam.db")


def get_connection():
    conn = sqlite3.connect(DB_PATH, timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA synchronous = NORMAL;")
    return conn


def init_db():
    conn = get_connection()
    cursor = conn.cursor()

    # 1. Tabla de Atenciones de Triage Médico Prehospitalario
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS atenciones (
        id TEXT PRIMARY KEY,
        codigo TEXT NOT NULL,
        timestamp TEXT NOT NULL,
        fecha TEXT NOT NULL,
        sector_id TEXT,
        sector_nombre TEXT,
        paramedico_id TEXT,
        paramedico_nombre TEXT,
        triage_color TEXT NOT NULL, -- ROJO, AMARILLO, VERDE, NEGRO
        paciente_nombre TEXT,
        paciente_edad INTEGER,
        paciente_genero TEXT,
        motivo TEXT,
        derivacion TEXT,            -- ACV, AMBULANCIA, ALTA
        ambulancia_codigo TEXT,
        hospital TEXT,
        detalles_json TEXT
    );
    """)

    # 2. Tabla de Logs de Auditoría y Trazabilidad
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS logs_auditoria (
        id TEXT PRIMARY KEY,
        timestamp TEXT NOT NULL,
        fecha TEXT NOT NULL,
        usuario TEXT NOT NULL,
        nombre_usuario TEXT NOT NULL,
        rol TEXT NOT NULL,
        accion TEXT NOT NULL,
        detalles TEXT NOT NULL,
        dispositivo TEXT NOT NULL
    );
    """)

    # 3. Tabla del Evento Masivo Activo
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

    # 4. Tabla de Claves de Acceso Temporal (Protección Telegram 2 Horas)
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

    # 5. Tabla de Configuración de Interfaz y Diseño Power BI
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS configuracion_ui (
        id TEXT PRIMARY KEY,
        config_json TEXT NOT NULL,
        actualizado_en TEXT NOT NULL,
        actualizado_por TEXT NOT NULL
    );
    """)

    # 6. Tabla de Sectores Operativos
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS sectores (
        id TEXT PRIMARY KEY,
        codigo TEXT NOT NULL,
        nombre TEXT NOT NULL,
        capacidad_personal INTEGER NOT NULL DEFAULT 4
    );
    """)

    # 7. Tabla de Áreas de Concentración de Víctimas (ACVs / PMAs)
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

    # 8. Tabla de Flota Móvil de Ambulancias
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

    # 9. Tabla de Personal Operativo / Brigadistas
    cursor.execute("""
    CREATE TABLE IF NOT EXISTS personal (
        id TEXT PRIMARY KEY,
        nombre TEXT NOT NULL,
        usuario TEXT NOT NULL,
        password_temporal TEXT NOT NULL,
        rol TEXT NOT NULL,
        sector_actual_id TEXT NOT NULL,
        sector_nombre TEXT NOT NULL,
        estado TEXT NOT NULL DEFAULT 'DISPONIBLE',
        atencion_actual_id TEXT,
        telefono TEXT NOT NULL,
        activo INTEGER NOT NULL DEFAULT 1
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
            'Ficha ' || NEW.codigo || ' actualizada: Triage ' || NEW.triage_color || ', Destino ' || COALESCE(NEW.derivacion, 'ALTA'),
            'SQLite_WAL_Engine'
        );
    END;
    """)

    # Poblar Evento por defecto si está vacío
    cursor.execute("SELECT COUNT(*) FROM evento;")
    if cursor.fetchone()[0] == 0:
        cursor.execute("""
        INSERT INTO evento (id, nombre, tipo, ciudad, lugar, fecha, horario, riesgo, aforo_estimado)
        VALUES (
            'evt-001',
            'OPERATIVO MASIVO SEPAM',
            'Evento de Concentración Masiva',
            'QUITO',
            'Estadio Olímpico Atahualpa / Explanada',
            '30 de septiembre de 2026',
            '16:00 - 23:30',
            'Alto',
            28000
        );
        """)

    # Poblar Sectores base si está vacía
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

    # Poblar ACVs base si está vacía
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

    # Poblar Ambulancias base si está vacía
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

    # Poblar Personal base (20 brigadistas) si está vacía
    cursor.execute("SELECT COUNT(*) FROM personal;")
    if cursor.fetchone()[0] == 0:
        personal_inicial = [
            ('param-1', 'Zuleyka Lara', 'param01', 'sepam01*', 'PARAMEDICO_CAMPO', 'sec-b', 'ZONA B - PUERTA Y ACCESOS', 'DISPONIBLE', None, '0991112201', 1),
            ('param-2', 'Aldahir Lara', 'param02', 'sepam02*', 'PARAMEDICO_CAMPO', 'sec-a', 'ZONA A - GRADAS', 'DISPONIBLE', None, '0991112202', 1),
            ('param-3', 'Carlos Mendoza', 'param03', 'sepam03*', 'PARAMEDICO_AMBULANCIA', 'sec-c', 'ZONA C - ESCENARIO Y FOSO', 'DISPONIBLE', None, '0991112203', 1),
            ('param-4', 'Diana Morales', 'param04', 'sepam04*', 'PARAMEDICO_AMBULANCIA', 'sec-c', 'ZONA C - ESCENARIO Y FOSO', 'DISPONIBLE', None, '0991112204', 1),
            ('param-5', 'Bryan Cajas', 'param05', 'sepam05*', 'PARAMEDICO_CAMPO', 'sec-a', 'ZONA A - GRADAS', 'DISPONIBLE', None, '0991112205', 1),
            ('param-6', 'Estefanía Quishpe', 'param06', 'sepam06*', 'PARAMEDICO_CAMPO', 'sec-a', 'ZONA A - GRADAS', 'DISPONIBLE', None, '0991112206', 1),
            ('param-7', 'Mateo Guanoluisa', 'param07', 'sepam07*', 'PARAMEDICO_CAMPO', 'sec-b', 'ZONA B - PUERTA Y ACCESOS', 'DISPONIBLE', None, '0991112207', 1),
            ('param-8', 'Gabriela Tipán', 'param08', 'sepam08*', 'PARAMEDICO_CAMPO', 'sec-c', 'ZONA C - ESCENARIO Y FOSO', 'DISPONIBLE', None, '0991112208', 1),
            ('param-9', 'Kevin Sornoza', 'param09', 'sepam09*', 'PARAMEDICO_CAMPO', 'sec-d', 'ZONA D - GENERAL Y CANCHA', 'DISPONIBLE', None, '0991112209', 1),
            ('param-10', 'Valeria Chimbo', 'param10', 'sepam10*', 'PARAMEDICO_CAMPO', 'sec-d', 'ZONA D - GENERAL Y CANCHA', 'DISPONIBLE', None, '0991112210', 1),
            ('param-11', 'Javier Paucar', 'param11', 'sepam11*', 'PARAMEDICO_CAMPO', 'sec-d', 'ZONA D - GENERAL Y CANCHA', 'DISPONIBLE', None, '0991112211', 1),
            ('param-12', 'Lorena Moncayo', 'param12', 'sepam12*', 'PARAMEDICO_CAMPO', 'sec-d', 'ZONA D - GENERAL Y CANCHA', 'DISPONIBLE', None, '0991112212', 1),
            ('param-13', 'Paulina Barreno', 'param13', 'sepam13*', 'PARAMEDICO_ACV', 'sec-c', 'ACV-1 TRIBUNA NORTE', 'DISPONIBLE', None, '0991112213', 1),
            ('param-14', 'David Chiluisa', 'param14', 'sepam14*', 'PARAMEDICO_ACV', 'sec-c', 'ACV-2 GENERAL SUR', 'DISPONIBLE', None, '0991112214', 1),
            ('param-15', 'Evelyn Sarzosa', 'param15', 'sepam15*', 'PARAMEDICO_CAMPO', 'sec-a', 'ZONA A - GRADAS', 'DISPONIBLE', None, '0991112215', 1),
            ('param-16', 'Santiago Benalcázar', 'param16', 'sepam16*', 'PARAMEDICO_CAMPO', 'sec-b', 'ZONA B - PUERTA Y ACCESOS', 'DISPONIBLE', None, '0991112216', 1),
            ('param-17', 'Camila Villalba', 'param17', 'sepam17*', 'PARAMEDICO_CAMPO', 'sec-c', 'ZONA C - ESCENARIO Y FOSO', 'DISPONIBLE', None, '0991112217', 1),
            ('param-18', 'Diego Pillajo', 'param18', 'sepam18*', 'PARAMEDICO_CAMPO', 'sec-d', 'ZONA D - GENERAL Y CANCHA', 'DISPONIBLE', None, '0991112218', 1),
            ('param-19', 'Tatiana Galarza', 'param19', 'sepam19*', 'PARAMEDICO_CAMPO', 'sec-b', 'ZONA B - PUERTA Y ACCESOS', 'DISPONIBLE', None, '0991112219', 1),
            ('param-20', 'Andrés Alomoto', 'param20', 'sepam20*', 'PARAMEDICO_CAMPO', 'sec-a', 'ZONA A - GRADAS', 'DISPONIBLE', None, '0991112220', 1),
        ]
        cursor.executemany(
            """INSERT INTO personal (
                id, nombre, usuario, password_temporal, rol,
                sector_actual_id, sector_nombre, estado, atencion_actual_id, telefono, activo
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);""",
            personal_inicial
        )

    # Poblar atenciones realistas si está vacía (solo en instalaciones nuevas)
    cursor.execute("SELECT COUNT(*) FROM atenciones;")
    if cursor.fetchone()[0] == 0:
        atenciones_iniciales = [
            (
                'at-001', 'AT-01-P03-101', '16:10:00', '30/09/2026', 'sec-c', 'ZONA C - ESCENARIO Y FOSO',
                'param-3', 'Carlos Mendoza', 'VERDE', 'Juan Carlos Pérez', 22, 'M',
                'Malestar general', 'ALTA', '', '',
                json.dumps({
                    'cedula': '1710034065',
                    'nombresPaciente': 'Juan Carlos',
                    'apellidosPaciente': 'Pérez',
                    'edadPaciente': 22,
                    'generoPaciente': 'M',
                    'motivoDetalle': 'Golpe de calor y deshidratación leve',
                    'ubicacionEspecifica': 'Frente a Tarima / Valla',
                    'estado': 'ALTA_IN_SITU',
                    'medicamentosInSitu': 'Suero Oral + Reposo',
                    'signosVitales': {'fc': 88, 'paSistolica': 120, 'paDiastolica': 80, 'fr': 16, 'spo2': 98, 'temperatura': 36.7, 'glasgow': 15}
                })
            ),
            (
                'at-002', 'AT-02-P02-225', '16:25:00', '30/09/2026', 'sec-a', 'ZONA A - GRADAS',
                'param-2', 'Aldahir Lara', 'AMARILLO', 'María Belén Andrade', 28, 'F',
                'Trauma o caída', 'ACV', '', '',
                json.dumps({
                    'cedula': '1720045077',
                    'nombresPaciente': 'María Belén',
                    'apellidosPaciente': 'Andrade',
                    'edadPaciente': 28,
                    'generoPaciente': 'F',
                    'motivoDetalle': 'Esguince de tobillo derecho por grada resbaladiza',
                    'ubicacionEspecifica': 'Grada Central',
                    'estado': 'EN_CONSULTA',
                    'acvDestinoId': 'acv-1',
                    'acvDestinoNombre': 'ACV 1 - TRIBUNA NORTE (PMA Principal)',
                    'medioTraslado': 'Silla de ruedas',
                    'medicamentosInSitu': 'Hielo / Crioterapia + Vendaje',
                    'signosVitales': {'fc': 94, 'paSistolica': 110, 'paDiastolica': 70, 'fr': 18, 'spo2': 97, 'temperatura': 36.6, 'glasgow': 15}
                })
            ),
            (
                'at-003', 'AT-03-P04-345', '16:45:00', '30/09/2026', 'sec-c', 'ZONA C - ESCENARIO Y FOSO',
                'param-4', 'Diana Morales', 'ROJO', 'Roberto Andrés Silva', 34, 'M',
                'Dificultad respiratoria', 'AMBULANCIA', 'ALFA-01', 'Hospital de Especialidades Eugenio Espejo',
                json.dumps({
                    'cedula': '1715432198',
                    'nombresPaciente': 'Roberto Andrés',
                    'apellidosPaciente': 'Silva',
                    'edadPaciente': 34,
                    'generoPaciente': 'M',
                    'motivoDetalle': 'Dificultad respiratoria severa / Asma exacerbada',
                    'ubicacionEspecifica': 'Foso Central',
                    'estado': 'TRASLADO_HOSPITALARIO',
                    'ambulanciaId': 'amb-1',
                    'ambulanciaCodigo': 'ALFA-01',
                    'paramedicoAmbulancia': 'Paramed. Carlos Mendoza',
                    'hojaAtencionNumero': 'MSP-002-2026-0003',
                    'casaSaludDestino': 'Hospital de Especialidades Eugenio Espejo',
                    'medicoReceptorHospital': 'Dr. Xavier Viteri (Emergencias)',
                    'horaEntregaHospital': '17:15',
                    'resolucionAmbulancia': 'TRASLADO_HOSPITAL',
                    'medicamentosInSitu': 'Oxígeno 10L + Salbutamol',
                    'signosVitales': {'fc': 125, 'paSistolica': 145, 'paDiastolica': 95, 'fr': 26, 'spo2': 88, 'temperatura': 36.9, 'glasgow': 14}
                })
            ),
            (
                'at-004', 'AT-04-P01-405', '17:05:00', '30/09/2026', 'sec-b', 'ZONA B - PUERTA Y ACCESOS',
                'param-1', 'Zuleyka Lara', 'VERDE', 'Sofía Victoria Mena', 19, 'F',
                'Herida cortante', 'ALTA', '', '',
                json.dumps({
                    'cedula': '1725678914',
                    'nombresPaciente': 'Sofía Victoria',
                    'apellidosPaciente': 'Mena',
                    'edadPaciente': 19,
                    'generoPaciente': 'F',
                    'motivoDetalle': 'Herida cortante superficial en mano izquierda',
                    'ubicacionEspecifica': 'Puerta de Ingreso',
                    'estado': 'ALTA_IN_SITU',
                    'medicamentosInSitu': 'Vendaje / Curación',
                    'signosVitales': {'fc': 76, 'paSistolica': 115, 'paDiastolica': 75, 'fr': 15, 'spo2': 99, 'temperatura': 36.5, 'glasgow': 15}
                })
            ),
            (
                'at-005', 'AT-05-P05-520', '17:20:00', '30/09/2026', 'sec-a', 'ZONA A - GRADAS',
                'param-5', 'Bryan Cajas', 'AMARILLO', 'Esteban Fernando Gómez', 45, 'M',
                'Malestar general', 'ACV', '', '',
                json.dumps({
                    'cedula': '1709876541',
                    'nombresPaciente': 'Esteban Fernando',
                    'apellidosPaciente': 'Gómez',
                    'edadPaciente': 45,
                    'generoPaciente': 'M',
                    'motivoDetalle': 'Crisis hipertensiva reactiva y cefalea pulsátil',
                    'ubicacionEspecifica': 'Grada Norte',
                    'estado': 'EN_SALA_ESPERA',
                    'acvDestinoId': 'acv-1',
                    'acvDestinoNombre': 'ACV 1 - TRIBUNA NORTE (PMA Principal)',
                    'medicamentosInSitu': 'Captopril 25mg sublingual',
                    'signosVitales': {'fc': 105, 'paSistolica': 170, 'paDiastolica': 105, 'fr': 19, 'spo2': 96, 'temperatura': 36.8, 'glasgow': 15}
                })
            )
        ]
        cursor.executemany("""
        INSERT INTO atenciones (id, codigo, timestamp, fecha, sector_id, sector_nombre, paramedico_id, paramedico_nombre, triage_color, paciente_nombre, paciente_edad, paciente_genero, motivo, derivacion, ambulancia_codigo, hospital, detalles_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
        """, atenciones_iniciales)

    # Limpiar configuracion_ui corrupta de versiones viejas (donde "tema" era string en lugar de objeto)
    cursor.execute("SELECT config_json FROM configuracion_ui WHERE id = 'default';")
    row_cfg = cursor.fetchone()
    if row_cfg:
        try:
            parsed_cfg = json.loads(row_cfg[0])
            if not isinstance(parsed_cfg, dict) or not isinstance(parsed_cfg.get("tema"), dict) or "textos" not in parsed_cfg:
                cursor.execute("DELETE FROM configuracion_ui WHERE id = 'default';")
        except Exception:
            cursor.execute("DELETE FROM configuracion_ui WHERE id = 'default';")

    conn.commit()
    conn.close()


if __name__ == "__main__":
    init_db()
    print(f"Base de datos SQLite inicializada exitosamente en: {DB_PATH}")
