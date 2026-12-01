import re
import sqlite3
import duckdb
import pandas as pd
from typing import Optional, Dict, Any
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
    """Sesión DuckDB OLAP 1.5 conectada al archivo SQLite activo con fallback offline garantizado."""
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


def obtener_resumen_operativo(evento_id: Optional[str] = None) -> Dict[str, Any]:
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


def obtener_analitica_ejecutiva(evento_id: Optional[str] = None) -> Dict[str, Any]:
    """
    Motor Analítico Columnar Avanzado DuckDB 1.5 (v5.0):
    Calcula Embudo Clínico, Índice de Severidad, Análisis de Pareto de Patologías,
    Ranking de Productividad de Brigadistas y Desglose de Auditoría por Módulo/Severidad.
    """
    ev_id = _resolver_evento_id(evento_id)
    con = get_duckdb_connection()
    try:
        base = obtener_resumen_operativo(ev_id)
        tri = base["triage"]
        total = int(tri.get("total_atenciones", 0) or 0)
        rojos = int(tri.get("rojos", 0) or 0)
        amarillos = int(tri.get("amarillos", 0) or 0)
        negros = int(tri.get("negros", 0) or 0)
        altas = int(tri.get("altas_en_sitio", 0) or 0)
        acv = int(tri.get("derivados_acv", 0) or 0)
        amb = int(tri.get("traslados_ambulancia", 0) or 0)

        indice_severidad = round(((rojos * 3 + amarillos * 2 + negros * 4) / max(1, total * 3)) * 100, 1) if total > 0 else 0.0
        tasa_resolucion_sitio = round((altas / max(1, total)) * 100, 1) if total > 0 else 0.0
        tasa_hospital = round((amb / max(1, total)) * 100, 1) if total > 0 else 0.0

        pareto_motivos = con.execute("""
            WITH conteo AS (
                SELECT 
                    COALESCE(NULLIF(motivo, ''), 'Sin motivo registrado') as motivo,
                    COUNT(*) as cantidad,
                    COUNT(CASE WHEN triage_color = 'ROJO' THEN 1 END) as criticos
                FROM sepam.atenciones
                WHERE evento_id = ?
                GROUP BY COALESCE(NULLIF(motivo, ''), 'Sin motivo registrado')
            ),
            tot AS (
                SELECT COALESCE(NULLIF(SUM(cantidad), 0), 1) as gran_total FROM conteo
            )
            SELECT 
                c.motivo,
                c.cantidad,
                c.criticos,
                ROUND((c.cantidad * 100.0) / t.gran_total, 1) as porcentaje,
                ROUND((SUM(c.cantidad) OVER (ORDER BY c.cantidad DESC, c.motivo ASC) * 100.0) / t.gran_total, 1) as porcentaje_acumulado
            FROM conteo c CROSS JOIN tot t
            ORDER BY c.cantidad DESC, c.motivo ASC;
        """, [ev_id]).df().to_dict(orient="records")

        productividad_brigadistas = con.execute("""
            SELECT 
                COALESCE(NULLIF(paramedico_nombre, ''), 'Brigadista General') as brigadista,
                COUNT(*) as total_atenciones,
                COUNT(CASE WHEN triage_color = 'ROJO' THEN 1 END) as casos_rojos,
                COUNT(CASE WHEN derivacion = 'AMBULANCIA' THEN 1 END) as traslados_msp002,
                COUNT(DISTINCT sector_nombre) as zonas_cubiertas
            FROM sepam.atenciones
            WHERE evento_id = ?
            GROUP BY COALESCE(NULLIF(paramedico_nombre, ''), 'Brigadista General')
            ORDER BY total_atenciones DESC, casos_rojos DESC;
        """, [ev_id]).df().to_dict(orient="records")

        auditoria_modulos = con.execute("""
            SELECT 
                COALESCE(NULLIF(accion, ''), 'SISTEMA') as accion,
                COUNT(*) as eventos
            FROM sepam.logs_auditoria
            GROUP BY COALESCE(NULLIF(accion, ''), 'SISTEMA')
            ORDER BY eventos DESC
            LIMIT 10;
        """).df().to_dict(orient="records")

        return {
            "evento_id": ev_id,
            "motor_olap": "DuckDB 1.5 Vectorized SQL",
            "embudo": {
                "total_ingresos": total,
                "altas_in_situ": altas,
                "estabilizados_acv": acv,
                "traslados_hospital_msp002": amb,
                "tasa_resolucion_sitio_pct": tasa_resolucion_sitio,
                "tasa_derivacion_hospital_pct": tasa_hospital,
                "indice_severidad_pct": min(100.0, indice_severidad)
            },
            "pareto_motivos": pareto_motivos,
            "productividad_brigadistas": productividad_brigadistas,
            "sectores": base["sectores"],
            "curva_horaria": base["curva_horaria"],
            "auditoria_top_acciones": auditoria_modulos,
            "total_logs": base["total_logs"]
        }
    finally:
        con.close()


def generar_reporte_excel(ruta_destino: str, evento_id: Optional[str] = None):
    """Genera el Libro Corporativo Oficial de 5 Hojas (.xlsx) mediante DuckDB 1.5 + OpenPyXL."""
    ev_id = _resolver_evento_id(evento_id)
    con = get_duckdb_connection()
    try:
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

        df_pareto = con.execute("""
            SELECT 
                COALESCE(NULLIF(motivo, ''), 'Sin motivo') as 'MOTIVO CLÍNICO',
                COUNT(*) as 'CASOS',
                COUNT(CASE WHEN triage_color = 'ROJO' THEN 1 END) as 'CRÍTICOS (ROJO)',
                COUNT(CASE WHEN derivacion = 'AMBULANCIA' THEN 1 END) as 'TRASLADOS MSP-002'
            FROM sepam.atenciones
            WHERE evento_id = ?
            GROUP BY COALESCE(NULLIF(motivo, ''), 'Sin motivo')
            ORDER BY COUNT(*) DESC;
        """, [ev_id]).df()

        df_brigadistas = con.execute("""
            SELECT 
                COALESCE(NULLIF(paramedico_nombre, ''), 'Brigadista') as 'BRIGADISTA / MÉDICO',
                COUNT(*) as 'ATENCIONES REGISTRADAS',
                COUNT(CASE WHEN triage_color = 'ROJO' THEN 1 END) as 'CASOS ROJOS',
                COUNT(CASE WHEN derivacion = 'AMBULANCIA' THEN 1 END) as 'DERIVACIONES HOSPITAL',
                COUNT(DISTINCT sector_nombre) as 'SECTORES CUBIERTOS'
            FROM sepam.atenciones
            WHERE evento_id = ?
            GROUP BY COALESCE(NULLIF(paramedico_nombre, ''), 'Brigadista')
            ORDER BY COUNT(*) DESC;
        """, [ev_id]).df()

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
                detalles_json as 'DETALLES CLÍNICOS Y MSP-002'
            FROM sepam.atenciones
            WHERE evento_id = ?
            ORDER BY timestamp DESC;
        """, [ev_id]).df()

        df_logs = con.execute("""
            SELECT 
                id as 'ID LOG',
                fecha as 'FECHA',
                timestamp as 'HORA',
                usuario as 'USUARIO',
                nombre_usuario as 'ACTOR',
                rol as 'ROL',
                accion as 'ACCIÓN',
                detalles as 'DETALLE OPERATIVO',
                dispositivo as 'DISPOSITIVO'
            FROM sepam.logs_auditoria
            ORDER BY fecha DESC, timestamp DESC;
        """).df()

        with pd.ExcelWriter(ruta_destino, engine='openpyxl') as writer:
            df_resumen.to_excel(writer, sheet_name='1_Resumen_Triage', index=False)
            df_pareto.to_excel(writer, sheet_name='2_Pareto_Patologias', index=False)
            df_brigadistas.to_excel(writer, sheet_name='3_Productividad_Personal', index=False)
            df_atenciones.to_excel(writer, sheet_name='4_Pacientes_MSP002', index=False)
            df_logs.to_excel(writer, sheet_name='5_Auditoria_Corporativa', index=False)

        return ruta_destino
    finally:
        con.close()


def generar_reporte_auditoria_excel(ruta_destino: str):
    """Exporta exclusivamente la bitácora completa de auditoría e integridad SHA-256."""
    con = get_duckdb_connection()
    try:
        df_logs = con.execute("""
            SELECT *
            FROM sepam.logs_auditoria
            ORDER BY fecha DESC, timestamp DESC;
        """).df()
        with pd.ExcelWriter(ruta_destino, engine='openpyxl') as writer:
            df_logs.to_excel(writer, sheet_name='Bitacora_Auditoria_Completa', index=False)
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
