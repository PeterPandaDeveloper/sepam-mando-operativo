import re
import sqlite3
import duckdb
import pandas as pd
from typing import Optional
from database import get_db_path, get_connection, obtener_evento_activo_id


def normalizar_hora_bloque(ts: str) -> str:
    """Convierte cualquier formato de hora ('16:25:00', '06:29 p. m.', '6:15 PM') a bloque 'HH:00' 24h."""
    if not ts:
        return "00:00"
    texto = str(ts).strip().lower()
    es_pm = any(p in texto for p in ["pm", "p. m.", "p.m."])
    es_am = any(a in texto for a in ["am", "a. m.", "a.m."])
    m = re.search(r"(\d{1,2})\s*:", texto)
    if not m:
        return "00:00"
    hora = int(m.group(1))
    if es_pm and hora < 12:
        hora += 12
    elif es_am and hora == 12:
        hora = 0
    hora = max(0, min(23, hora))
    return f"{hora:02d}:00"


def _resolver_evento_id(evento_id: Optional[str] = None) -> str:
    if evento_id:
        return evento_id
    conn = get_connection()
    ev_id = obtener_evento_activo_id(conn.cursor())
    conn.close()
    return ev_id


def get_duckdb_connection():
    """Sesión DuckDB conectada al archivo SQLite activo con fallback offline garantizado."""
    db_path = get_db_path()
    con = duckdb.connect()
    extension_cargada = False

    try:
        con.execute("LOAD sqlite;")
        extension_cargada = True
    except Exception:
        try:
            con.execute("INSTALL sqlite;")
            con.execute("LOAD sqlite;")
            extension_cargada = True
        except Exception:
            extension_cargada = False

    if extension_cargada:
        safe_db_path = db_path.replace("\\", "/").replace("'", "''")
        con.execute(f"ATTACH '{safe_db_path}' AS sepam (TYPE SQLITE);")
    else:
        sq_conn = sqlite3.connect(db_path)
        df_atenciones = pd.read_sql("SELECT * FROM atenciones", sq_conn)
        df_logs = pd.read_sql("SELECT * FROM logs_auditoria", sq_conn)
        sq_conn.close()
        con.execute("CREATE SCHEMA IF NOT EXISTS sepam;")
        con.register("df_atenciones_temp", df_atenciones)
        con.register("df_logs_temp", df_logs)
        con.execute("CREATE OR REPLACE VIEW sepam.atenciones AS SELECT * FROM df_atenciones_temp;")
        con.execute("CREATE OR REPLACE VIEW sepam.logs_auditoria AS SELECT * FROM df_logs_temp;")

    return con


def obtener_resumen_operativo(evento_id: Optional[str] = None):
    ev_id = _resolver_evento_id(evento_id)
    con = get_duckdb_connection()
    try:
        triage_stats = con.execute("""
            SELECT 
                COUNT(*) as total_atenciones,
                COUNT(CASE WHEN triage_color = 'ROJO' THEN 1 END) as rojos,
                COUNT(CASE WHEN triage_color = 'AMARILLO' THEN 1 END) as amarillos,
                COUNT(CASE WHEN triage_color = 'VERDE' THEN 1 END) as verdes,
                COUNT(CASE WHEN triage_color = 'NEGRO' THEN 1 END) as negros,
                COUNT(CASE WHEN derivacion = 'AMBULANCIA' THEN 1 END) as traslados_ambulancia,
                COUNT(CASE WHEN derivacion = 'ALTA' THEN 1 END) as altas_en_sitio,
                COUNT(CASE WHEN derivacion = 'ACV' THEN 1 END) as derivados_acv,
                COALESCE(ROUND(AVG(NULLIF(paciente_edad, 0)), 1), 0) as edad_promedio
            FROM sepam.atenciones
            WHERE evento_id = ?;
        """, [ev_id]).df().to_dict(orient="records")[0]

        sectores = con.execute("""
            SELECT 
                COALESCE(NULLIF(sector_nombre, ''), 'ZONA GENERAL') as sector_nombre,
                COUNT(*) as atenciones,
                COUNT(CASE WHEN triage_color = 'ROJO' THEN 1 END) as criticos
            FROM sepam.atenciones
            WHERE evento_id = ?
            GROUP BY COALESCE(NULLIF(sector_nombre, ''), 'ZONA GENERAL')
            ORDER BY atenciones DESC;
        """, [ev_id]).df().to_dict(orient="records")

        df_raw_horas = con.execute("""
            SELECT timestamp, triage_color
            FROM sepam.atenciones
            WHERE evento_id = ?;
        """, [ev_id]).df()

        curva_horaria = []
        if not df_raw_horas.empty:
            df_raw_horas["hora"] = df_raw_horas["timestamp"].apply(normalizar_hora_bloque)
            con.register("df_horas_norm", df_raw_horas)
            curva_horaria = con.execute("""
                SELECT 
                    hora,
                    COUNT(*) as total,
                    COUNT(CASE WHEN triage_color = 'ROJO' THEN 1 END) as rojo,
                    COUNT(CASE WHEN triage_color = 'AMARILLO' THEN 1 END) as amarillo,
                    COUNT(CASE WHEN triage_color = 'VERDE' THEN 1 END) as verde
                FROM df_horas_norm
                GROUP BY hora
                ORDER BY hora ASC;
            """).df().to_dict(orient="records")

        total_logs = con.execute("SELECT COUNT(*) FROM sepam.logs_auditoria;").fetchone()[0]

        return {
            "evento_id": ev_id,
            "triage": triage_stats,
            "sectores": sectores,
            "curva_horaria": curva_horaria,
            "total_logs": total_logs
        }
    finally:
        con.close()


def generar_reporte_excel(ruta_destino: str, evento_id: Optional[str] = None):
    """Genera un archivo Excel profesional multi-hoja filtrado por evento usando DuckDB y Pandas."""
    ev_id = _resolver_evento_id(evento_id)
    con = get_duckdb_connection()
    try:
        df_atenciones = con.execute("""
            SELECT 
                codigo as 'CÓDIGO',
                timestamp as 'HORA',
                fecha as 'FECHA',
                sector_nombre as 'SECTOR',
                paramedico_nombre as 'PARAMÉDICO',
                triage_color as 'TRIAGE',
                paciente_nombre as 'PACIENTE',
                paciente_edad as 'EDAD',
                paciente_genero as 'GÉNERO',
                motivo as 'MOTIVO DE ATENCIÓN',
                derivacion as 'RESOLUCIÓN / DESTINO',
                ambulancia_codigo as 'AMBULANCIA',
                hospital as 'HOSPITAL RECEPTOR',
                detalles_json as 'DETALLES CLÍNICOS'
            FROM sepam.atenciones
            WHERE evento_id = ?
            ORDER BY timestamp DESC;
        """, [ev_id]).df()

        df_logs = con.execute("""
            SELECT 
                timestamp as 'HORA',
                fecha as 'FECHA',
                usuario as 'USUARIO',
                nombre_usuario as 'NOMBRE',
                rol as 'ROL',
                accion as 'ACCIÓN',
                detalles as 'DETALLE OPERATIVO',
                dispositivo as 'DISPOSITIVO'
            FROM sepam.logs_auditoria
            ORDER BY timestamp DESC;
        """).df()

        df_resumen = con.execute("""
            SELECT 
                triage_color as 'CLASIFICACIÓN TRIAGE',
                COUNT(*) as 'TOTAL PACIENTES',
                COALESCE(ROUND(COUNT(*) * 100.0 / NULLIF((SELECT COUNT(*) FROM sepam.atenciones WHERE evento_id = ?), 0), 1), 0.0) || '%' as 'PORCENTAJE'
            FROM sepam.atenciones
            WHERE evento_id = ?
            GROUP BY triage_color
            ORDER BY COUNT(*) DESC;
        """, [ev_id, ev_id]).df()

        with pd.ExcelWriter(ruta_destino, engine='openpyxl') as writer:
            df_resumen.to_excel(writer, sheet_name='Resumen General Triage', index=False)
            df_atenciones.to_excel(writer, sheet_name='Atenciones de Campo', index=False)
            df_logs.to_excel(writer, sheet_name='Bitácora de Auditoría', index=False)

        return ruta_destino
    finally:
        con.close()


def generar_reporte_csv(ruta_destino: str, evento_id: Optional[str] = None):
    ev_id = _resolver_evento_id(evento_id)
    con = get_duckdb_connection()
    try:
        df = con.execute(
            "SELECT * FROM sepam.atenciones WHERE evento_id = ? ORDER BY timestamp DESC;",
            [ev_id]
        ).df()
        df.to_csv(ruta_destino, index=False, encoding='utf-8-sig')
        return ruta_destino
    finally:
        con.close()
