import os
import json
import time
import uuid
import re
from datetime import datetime
from contextlib import asynccontextmanager
import uvicorn
from fastapi import FastAPI, HTTPException, Header, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from typing import Optional, Dict, Any, List

from database import get_connection, init_db, DB_PATH
import analytics
import network_manager
from redis_service import redis_service
import telegram_service

init_db()


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Limpiar cache corrupta de versiones previas en Redis si existe
    if redis_service.is_online():
        try:
            raw_cfg = redis_service.client.get("sepam:config_ui")
            if raw_cfg:
                parsed = json.loads(raw_cfg)
                if not isinstance(parsed, dict) or not isinstance(parsed.get("tema"), dict) or "textos" not in parsed:
                    redis_service.client.delete("sepam:config_ui")
        except Exception:
            pass
    telegram_service.telegram_bot.iniciar()
    yield
    telegram_service.telegram_bot.detener()


app = FastAPI(
    title="SEPAM - Backend de Mando Operativo",
    description="Arquitectura Políglota de Campo: SQLite 3 (WAL) + DuckDB 1.5 OLAP + Redis 7 NoSQL In-Memory",
    version="3.1.0",
    lifespan=lifespan
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def exigir_clave_pmu(x_sepam_key: Optional[str] = Header(default=None)):
    """Valida que las operaciones administrativas provengan de una sesión autorizada del PMU."""
    if not x_sepam_key:
        raise HTTPException(status_code=401, detail="Se requiere clave activa del Puesto de Mando (X-SEPAM-Key).")
    valido, _, _, msj = telegram_service.verificar_clave(x_sepam_key)
    if not valido:
        raise HTTPException(status_code=401, detail=msj)
    return x_sepam_key


def slug_seguro(texto: str) -> str:
    limpio = re.sub(r"[^A-Za-z0-9]+", "_", (texto or "SEPAM").strip()).strip("_")
    return limpio[:40] or "SEPAM"


# ==================== MODELOS PYDANTIC ====================

class EventoUpdate(BaseModel):
    nombre: str
    tipo: str
    ciudad: str
    lugar: str
    fecha: str
    horario: str
    riesgo: str
    aforo_estimado: int


class AtencionCreate(BaseModel):
    id: Optional[str] = None
    codigo: str
    timestamp: str
    fecha: str
    sector_id: Optional[str] = ""
    sector_nombre: Optional[str] = ""
    paramedico_id: Optional[str] = ""
    paramedico_nombre: Optional[str] = ""
    triage_color: Optional[str] = "VERDE"
    paciente_nombre: Optional[str] = "No identificado"
    paciente_edad: Optional[int] = 0
    paciente_genero: Optional[str] = "DESCONOCIDO"
    motivo: Optional[str] = "Sin motivo registrado"
    derivacion: Optional[str] = "ALTA"
    ambulancia_codigo: Optional[str] = ""
    hospital: Optional[str] = ""
    detalles: Optional[Dict[str, Any]] = None


class LogCreate(BaseModel):
    id: Optional[str] = None
    timestamp: str
    fecha: str
    usuario: str
    nombre_usuario: str
    rol: str
    accion: str
    detalles: str
    dispositivo: Optional[str] = "Web"


class ClaveVerificar(BaseModel):
    key: str


class PinDirectorVerificar(BaseModel):
    pin: str


class ClaveGenerar(BaseModel):
    solicitado_por: Optional[str] = "Web SuperAdmin"
    duracion_horas: Optional[int] = 2


class TelegramConfig(BaseModel):
    token: str


class ConfigUiUpdate(BaseModel):
    config: Dict[str, Any]
    usuario: Optional[str] = "Super Usuario PMU"


class SectorPayload(BaseModel):
    id: Optional[str] = None
    codigo: str
    nombre: str
    capacidadPersonal: int = 4


class AcvPayload(BaseModel):
    id: Optional[str] = None
    codigo: str
    nombre: str
    ubicacion: str
    encargado: str
    capacidadCamillas: int = 6
    activo: bool = True


class AmbulanciaPayload(BaseModel):
    id: Optional[str] = None
    codigo: str
    placa: str
    tipo: str
    paramedicoResponsable: str
    conductor: Optional[str] = ""
    estado: str = "DISPONIBLE"
    hospitalActual: Optional[str] = ""
    activo: bool = True


class ParamedicoPayload(BaseModel):
    id: Optional[str] = None
    nombre: str
    usuario: str
    passwordTemporal: str
    rol: str
    sectorActualId: str
    sectorNombre: str
    estado: str = "DISPONIBLE"
    atencionActualId: Optional[str] = None
    telefono: str
    activo: bool = True


# ==================== ESTADO Y SALUD ====================

@app.get("/")
def raiz():
    dist_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "dist", "sepam-mando-operativo", "browser")
    if os.path.exists(os.path.join(dist_path, "index.html")):
        return RedirectResponse(url="/sepam/")
    return {
        "sistema": "SEPAM - Mando Operativo",
        "arquitectura": "Persistencia Políglota Tri-Motor",
        "version": "3.1.0",
        "motores": {
            "oltp_transaccional": "SQLite 3 (WAL mode)",
            "olap_analitico": "DuckDB 1.5 (Vectorizado)",
            "nosql_tiempo_real": "Redis 7 (In-Memory Pub/Sub & Cache)"
        },
        "estado": "OPERACIONAL"
    }


@app.get("/api/estado")
def estado():
    conn = get_connection()
    c = conn.cursor()
    c.execute("SELECT COUNT(*) FROM atenciones;")
    total_atenciones = c.fetchone()[0]
    c.execute("SELECT COUNT(*) FROM logs_auditoria;")
    total_logs = c.fetchone()[0]
    c.execute("SELECT nombre FROM evento LIMIT 1;")
    evento_row = c.fetchone()
    evento_nombre = evento_row[0] if evento_row else "Sin evento"
    conn.close()

    redis_info = redis_service.get_info()

    return {
        "status": "ONLINE",
        "evento_activo": evento_nombre,
        "total_atenciones": total_atenciones,
        "total_logs": total_logs,
        "motores": {
            "oltp": "SQLite 3 (WAL)",
            "olap": "DuckDB 1.5",
            "nosql": f"Redis 7 ({redis_info.get('estado', 'OFFLINE')})"
        },
        "redis": redis_info
    }


# ==================== REDIS NOSQL & ALERTAS ====================

@app.get("/api/redis/estado")
def estado_redis():
    return redis_service.get_info()


@app.get("/api/alertas/recientes")
def alertas_recientes(limite: int = 10):
    return redis_service.obtener_alertas_recientes(limite=limite)


@app.post("/api/alertas/test")
def disparar_alerta_prueba(_: str = Depends(exigir_clave_pmu)):
    ahora_str = datetime.now().strftime("%H:%M:%S")
    alerta_prueba = {
        "id": f"sim-{uuid.uuid4().hex[:8]}",
        "codigo": "SIM-01",
        "triage_color": "ROJO",
        "sector_nombre": "ZONA C - ESCENARIO Y FOSO",
        "paciente_nombre": "PACIENTE DE SIMULACRO",
        "motivo": "Simulacro de paro / asfixia por aglomeración",
        "derivacion": "AMBULANCIA",
        "hora": ahora_str,
        "tipo_alerta": "CRITICA"
    }
    enviado = redis_service.publicar_alerta(alerta_prueba)
    return {"mensaje": "Alerta de prueba emitida en Redis", "exito": enviado, "alerta": alerta_prueba}


# ==================== AUTENTICACIÓN Y TELEGRAM ====================

@app.post("/api/auth/verificar-key")
def verificar_key(item: ClaveVerificar):
    valido, ttl, datos, msj = telegram_service.verificar_clave(item.key)
    if not valido:
        return {
            "valido": False,
            "mensaje": msj,
            "expira_en_segundos": 0
        }
    return {
        "valido": True,
        "mensaje": msj,
        "expira_en_segundos": ttl,
        "expira_at_timestamp": datos.get("expira_at_timestamp") if datos else int((time.time() + ttl) * 1000),
        "hora_expira": datos.get("hora_expira", "2 horas"),
        "clave": item.key.strip(),
        "datos": datos
    }


@app.post("/api/auth/verificar-pin")
def verificar_pin(item: PinDirectorVerificar):
    valido, info, msj = telegram_service.verificar_pin_director(item.pin)
    if not valido or not info:
        return {
            "valido": False,
            "mensaje": msj,
            "expira_en_segundos": 0
        }
    return {
        "valido": True,
        "mensaje": msj,
        "expira_en_segundos": info["duracion_segundos"],
        "expira_at_timestamp": info["expira_at_timestamp"],
        "hora_expira": info["hora_expira"],
        "clave": info["clave"],
        "datos": info
    }


@app.post("/api/auth/generar-key")
def generar_key(item: Optional[ClaveGenerar] = None, _: str = Depends(exigir_clave_pmu)):
    solicitado_por = item.solicitado_por if item else "Web SuperAdmin"
    duracion = item.duracion_horas if item else 2

    nueva_clave = telegram_service.generar_codigo_seguro()
    info = telegram_service.registrar_clave_en_persistencia(
        clave=nueva_clave,
        generada_por=solicitado_por,
        duracion_horas=duracion
    )
    return {
        "mensaje": "Clave generada exitosamente",
        "clave": nueva_clave,
        "expira_en_segundos": info["duracion_segundos"],
        "expira_at_timestamp": info["expira_at_timestamp"],
        "hora_expira": info["hora_expira"],
        "fecha_expira": info["fecha_expira"],
        "enlace_directo": f"{telegram_service.DASHBOARD_URL}/?key={nueva_clave}"
    }


@app.get("/api/auth/claves-activas")
def listar_claves(_: str = Depends(exigir_clave_pmu)):
    return telegram_service.listar_claves_vigentes()


@app.get("/api/auth/telegram-info")
def info_telegram():
    bot = telegram_service.telegram_bot
    return {
        "activo": bot.activo,
        "tiene_token": bool(bot.token and not bot.token.endswith("example")),
        "dashboard_url": telegram_service.DASHBOARD_URL,
        "duracion_default": "2 Horas (7200s)"
    }


@app.post("/api/auth/config-telegram")
def configurar_telegram(item: TelegramConfig, _: str = Depends(exigir_clave_pmu)):
    telegram_service.telegram_bot.configurar_token(item.token)
    return {
        "mensaje": "Token de Telegram configurado exitosamente",
        "activo": telegram_service.telegram_bot.activo
    }


# ==================== GESTIÓN DE EVENTO ====================

@app.get("/api/evento")
def obtener_evento():
    conn = get_connection()
    c = conn.cursor()
    c.execute("SELECT * FROM evento LIMIT 1;")
    row = c.fetchone()
    conn.close()
    if not row:
        raise HTTPException(status_code=404, detail="No hay evento configurado")
    return dict(row)


@app.post("/api/evento")
def actualizar_evento(data: EventoUpdate, _: str = Depends(exigir_clave_pmu)):
    conn = get_connection()
    c = conn.cursor()
    c.execute("""
        INSERT OR REPLACE INTO evento (
            id, nombre, tipo, ciudad, lugar, fecha, horario, riesgo, aforo_estimado
        ) VALUES ('evt-001', ?, ?, ?, ?, ?, ?, ?, ?);
    """, (data.nombre, data.tipo, data.ciudad, data.lugar, data.fecha, data.horario, data.riesgo, data.aforo_estimado))
    conn.commit()
    conn.close()
    redis_service.invalidar_cache()
    return {"mensaje": "Evento actualizado exitosamente"}


# ==================== RECURSOS OPERATIVOS PERSISTENTES (CRUD COMPLETO) ====================

def _leer_recursos_db() -> Dict[str, Any]:
    conn = get_connection()
    c = conn.cursor()

    c.execute("SELECT * FROM sectores ORDER BY codigo ASC;")
    sectores = [
        {
            "id": r["id"],
            "codigo": r["codigo"],
            "nombre": r["nombre"],
            "capacidadPersonal": r["capacidad_personal"]
        }
        for r in c.fetchall()
    ]

    c.execute("SELECT * FROM acvs ORDER BY codigo ASC;")
    acvs = [
        {
            "id": r["id"],
            "codigo": r["codigo"],
            "nombre": r["nombre"],
            "ubicacion": r["ubicacion"],
            "encargado": r["encargado"],
            "capacidadCamillas": r["capacidad_camillas"],
            "activo": bool(r["activo"])
        }
        for r in c.fetchall()
    ]

    c.execute("SELECT * FROM ambulancias ORDER BY codigo ASC;")
    ambulancias = [
        {
            "id": r["id"],
            "codigo": r["codigo"],
            "placa": r["placa"],
            "tipo": r["tipo"],
            "paramedicoResponsable": r["paramedico_responsable"],
            "conductor": r["conductor"] or "",
            "estado": r["estado"],
            "hospitalActual": r["hospital_actual"] or "",
            "activo": bool(r["activo"])
        }
        for r in c.fetchall()
    ]

    c.execute("SELECT * FROM personal ORDER BY id ASC;")
    personal = [
        {
            "id": r["id"],
            "nombre": r["nombre"],
            "usuario": r["usuario"],
            "passwordTemporal": r["password_temporal"],
            "rol": r["rol"],
            "sectorActualId": r["sector_actual_id"],
            "sectorNombre": r["sector_nombre"],
            "estado": r["estado"],
            "atencionActualId": r["atencion_actual_id"],
            "telefono": r["telefono"],
            "activo": bool(r["activo"])
        }
        for r in c.fetchall()
    ]

    conn.close()
    return {
        "sectores": sectores,
        "acvs": acvs,
        "ambulancias": ambulancias,
        "personal": personal
    }


@app.get("/api/recursos")
def obtener_recursos():
    """Devuelve en una sola llamada sectores, ACVs, ambulancias y personal operativo."""
    return _leer_recursos_db()


@app.post("/api/sectores")
def guardar_sector(item: SectorPayload, _: str = Depends(exigir_clave_pmu)):
    sec_id = item.id or f"sec-{int(time.time() * 1000)}"
    conn = get_connection()
    conn.execute(
        "INSERT OR REPLACE INTO sectores (id, codigo, nombre, capacidad_personal) VALUES (?, ?, ?, ?);",
        (sec_id, item.codigo, item.nombre, item.capacidadPersonal)
    )
    conn.commit()
    conn.close()
    return {"mensaje": "Sector guardado", "id": sec_id}


@app.delete("/api/sectores/{sec_id}")
def eliminar_sector(sec_id: str, _: str = Depends(exigir_clave_pmu)):
    conn = get_connection()
    conn.execute("DELETE FROM sectores WHERE id = ?;", (sec_id,))
    conn.commit()
    conn.close()
    return {"mensaje": "Sector eliminado"}


@app.post("/api/acvs")
def guardar_acv(item: AcvPayload, _: str = Depends(exigir_clave_pmu)):
    acv_id = item.id or f"acv-{int(time.time() * 1000)}"
    conn = get_connection()
    conn.execute(
        """INSERT OR REPLACE INTO acvs (id, codigo, nombre, ubicacion, encargado, capacidad_camillas, activo)
           VALUES (?, ?, ?, ?, ?, ?, ?);""",
        (acv_id, item.codigo, item.nombre, item.ubicacion, item.encargado, item.capacidadCamillas, 1 if item.activo else 0)
    )
    conn.commit()
    conn.close()
    return {"mensaje": "ACV guardado", "id": acv_id}


@app.post("/api/acvs/lote")
def importar_acvs_lote(items: List[AcvPayload], _: str = Depends(exigir_clave_pmu)):
    conn = get_connection()
    for item in items:
        acv_id = item.id or f"acv-{uuid.uuid4().hex[:6]}"
        conn.execute(
            """INSERT OR REPLACE INTO acvs (id, codigo, nombre, ubicacion, encargado, capacidad_camillas, activo)
               VALUES (?, ?, ?, ?, ?, ?, ?);""",
            (acv_id, item.codigo, item.nombre, item.ubicacion, item.encargado, item.capacidadCamillas, 1 if item.activo else 0)
        )
    conn.commit()
    conn.close()
    return {"mensaje": f"{len(items)} puestos ACV guardados"}


@app.delete("/api/acvs/{acv_id}")
def eliminar_acv(acv_id: str, _: str = Depends(exigir_clave_pmu)):
    conn = get_connection()
    conn.execute("DELETE FROM acvs WHERE id = ?;", (acv_id,))
    conn.commit()
    conn.close()
    return {"mensaje": "ACV eliminado"}


@app.post("/api/ambulancias")
def guardar_ambulancia(item: AmbulanciaPayload):
    """Permite tanto CRUD admin como cambio de estado en ruta desde la unidad móvil."""
    amb_id = item.id or f"amb-{int(time.time() * 1000)}"
    conn = get_connection()
    conn.execute(
        """INSERT OR REPLACE INTO ambulancias (
            id, codigo, placa, tipo, paramedico_responsable, conductor, estado, hospital_actual, activo
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);""",
        (
            amb_id, item.codigo, item.placa, item.tipo,
            item.paramedicoResponsable, item.conductor or "", item.estado,
            item.hospitalActual or "", 1 if item.activo else 0
        )
    )
    conn.commit()
    conn.close()
    return {"mensaje": "Ambulancia guardada", "id": amb_id}


@app.post("/api/ambulancias/lote")
def importar_ambulancias_lote(items: List[AmbulanciaPayload], _: str = Depends(exigir_clave_pmu)):
    conn = get_connection()
    for item in items:
        amb_id = item.id or f"amb-{uuid.uuid4().hex[:6]}"
        conn.execute(
            """INSERT OR REPLACE INTO ambulancias (
                id, codigo, placa, tipo, paramedico_responsable, conductor, estado, hospital_actual, activo
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);""",
            (
                amb_id, item.codigo, item.placa, item.tipo,
                item.paramedicoResponsable, item.conductor or "", item.estado,
                item.hospitalActual or "", 1 if item.activo else 0
            )
        )
    conn.commit()
    conn.close()
    return {"mensaje": f"{len(items)} ambulancias guardadas"}


@app.delete("/api/ambulancias/{amb_id}")
def eliminar_ambulancia(amb_id: str, _: str = Depends(exigir_clave_pmu)):
    conn = get_connection()
    conn.execute("DELETE FROM ambulancias WHERE id = ?;", (amb_id,))
    conn.commit()
    conn.close()
    return {"mensaje": "Ambulancia eliminada"}


@app.post("/api/personal")
def guardar_personal(item: ParamedicoPayload):
    """Guarda o actualiza estado/ubicación de un brigadista."""
    p_id = item.id or f"param-{int(time.time() * 1000)}"
    conn = get_connection()
    conn.execute(
        """INSERT OR REPLACE INTO personal (
            id, nombre, usuario, password_temporal, rol,
            sector_actual_id, sector_nombre, estado, atencion_actual_id, telefono, activo
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);""",
        (
            p_id, item.nombre, item.usuario, item.passwordTemporal, item.rol,
            item.sectorActualId, item.sectorNombre, item.estado,
            item.atencionActualId, item.telefono, 1 if item.activo else 0
        )
    )
    conn.commit()
    conn.close()
    return {"mensaje": "Personal guardado", "id": p_id}


@app.post("/api/personal/lote")
def importar_personal_lote(items: List[ParamedicoPayload], _: str = Depends(exigir_clave_pmu)):
    conn = get_connection()
    for item in items:
        p_id = item.id or f"param-{uuid.uuid4().hex[:6]}"
        conn.execute(
            """INSERT OR REPLACE INTO personal (
                id, nombre, usuario, password_temporal, rol,
                sector_actual_id, sector_nombre, estado, atencion_actual_id, telefono, activo
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);""",
            (
                p_id, item.nombre, item.usuario, item.passwordTemporal, item.rol,
                item.sectorActualId, item.sectorNombre, item.estado,
                item.atencionActualId, item.telefono, 1 if item.activo else 0
            )
        )
    conn.commit()
    conn.close()
    return {"mensaje": f"{len(items)} brigadistas guardados"}


@app.delete("/api/personal/{p_id}")
def eliminar_personal(p_id: str, _: str = Depends(exigir_clave_pmu)):
    conn = get_connection()
    conn.execute("DELETE FROM personal WHERE id = ?;", (p_id,))
    conn.commit()
    conn.close()
    return {"mensaje": "Personal eliminado"}


# ==================== CONFIGURACIÓN VISUAL POWER BI ====================

def _es_config_ui_valida(cfg: Any) -> bool:
    return (
        isinstance(cfg, dict)
        and isinstance(cfg.get("tema"), dict)
        and isinstance(cfg.get("textos"), dict)
        and isinstance(cfg.get("visibilidad"), dict)
    )


@app.get("/api/config-ui")
def obtener_config_ui():
    if redis_service.is_online():
        try:
            cached = redis_service.client.get("sepam:config_ui")
            if cached:
                parsed = json.loads(cached)
                if _es_config_ui_valida(parsed):
                    return parsed
                redis_service.client.delete("sepam:config_ui")
        except Exception:
            pass

    conn = get_connection()
    c = conn.cursor()
    c.execute("SELECT config_json FROM configuracion_ui WHERE id = 'default' LIMIT 1;")
    row = c.fetchone()
    conn.close()
    if row:
        try:
            parsed = json.loads(row[0])
            if _es_config_ui_valida(parsed):
                return parsed
        except Exception:
            pass
    return None


@app.post("/api/config-ui")
def guardar_config_ui(item: ConfigUiUpdate, _: str = Depends(exigir_clave_pmu)):
    if not _es_config_ui_valida(item.config):
        raise HTTPException(status_code=400, detail="Estructura de configuración visual inválida.")
    config_str = json.dumps(item.config, ensure_ascii=False)
    ahora = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    conn = get_connection()
    c = conn.cursor()
    c.execute("""
        INSERT OR REPLACE INTO configuracion_ui (id, config_json, actualizado_en, actualizado_por)
        VALUES ('default', ?, ?, ?);
    """, (config_str, ahora, item.usuario or "Super Usuario PMU"))
    conn.commit()
    conn.close()

    if redis_service.is_online():
        try:
            redis_service.client.set("sepam:config_ui", config_str)
        except Exception:
            pass

    return {"mensaje": "Diseño del Puesto de Mando sincronizado en servidor", "timestamp": ahora}


# ==================== GESTIÓN TRANSACCIONAL DE ATENCIONES ====================

@app.get("/api/atenciones")
def listar_atenciones():
    conn = get_connection()
    c = conn.cursor()
    c.execute("SELECT * FROM atenciones ORDER BY timestamp DESC;")
    rows = c.fetchall()
    conn.close()

    resultado = []
    for r in rows:
        d = dict(r)
        if d.get("detalles_json"):
            try:
                d["detalles"] = json.loads(d["detalles_json"])
            except Exception:
                d["detalles"] = {}
        resultado.append(d)
    return resultado


@app.post("/api/atenciones")
def guardar_atencion(item: AtencionCreate):
    conn = get_connection()
    c = conn.cursor()

    atencion_id = item.id or f"at-{int(time.time() * 1000)}"
    detalles_str = json.dumps(item.detalles or {}, ensure_ascii=False)
    color_seguro = (item.triage_color or "VERDE").upper()
    if color_seguro not in ("ROJO", "AMARILLO", "VERDE", "NEGRO"):
        color_seguro = "VERDE"

    # Upsert limpio compatible con triggers AFTER INSERT / AFTER UPDATE (evitando doble log de INSERT OR REPLACE)
    c.execute("SELECT 1 FROM atenciones WHERE id = ?;", (atencion_id,))
    existe = c.fetchone() is not None

    if existe:
        c.execute("""
            UPDATE atenciones SET
                codigo = ?, timestamp = ?, fecha = ?, sector_id = ?, sector_nombre = ?,
                paramedico_id = ?, paramedico_nombre = ?, triage_color = ?, paciente_nombre = ?,
                paciente_edad = ?, paciente_genero = ?, motivo = ?, derivacion = ?,
                ambulancia_codigo = ?, hospital = ?, detalles_json = ?
            WHERE id = ?;
        """, (
            item.codigo, item.timestamp, item.fecha, item.sector_id, item.sector_nombre,
            item.paramedico_id, item.paramedico_nombre, color_seguro, item.paciente_nombre,
            item.paciente_edad, item.paciente_genero, item.motivo, item.derivacion,
            item.ambulancia_codigo, item.hospital, detalles_str, atencion_id
        ))
    else:
        c.execute("""
            INSERT INTO atenciones (
                id, codigo, timestamp, fecha, sector_id, sector_nombre,
                paramedico_id, paramedico_nombre, triage_color, paciente_nombre,
                paciente_edad, paciente_genero, motivo, derivacion, ambulancia_codigo,
                hospital, detalles_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
        """, (
            atencion_id, item.codigo, item.timestamp, item.fecha, item.sector_id, item.sector_nombre,
            item.paramedico_id, item.paramedico_nombre, color_seguro, item.paciente_nombre,
            item.paciente_edad, item.paciente_genero, item.motivo, item.derivacion, item.ambulancia_codigo,
            item.hospital, detalles_str
        ))

    conn.commit()
    conn.close()

    redis_service.invalidar_cache()

    if color_seguro in ["ROJO", "AMARILLO"] or item.derivacion == "AMBULANCIA":
        alerta = {
            "id": f"{atencion_id}-{int(time.time())}",
            "codigo": item.codigo,
            "triage_color": color_seguro,
            "sector_nombre": item.sector_nombre or "General",
            "paciente_nombre": item.paciente_nombre or "No identificado",
            "motivo": item.motivo or "Sin motivo",
            "derivacion": item.derivacion or "ALTA",
            "hora": item.timestamp,
            "tipo_alerta": "CRITICA" if color_seguro == "ROJO" else "URGENTE"
        }
        redis_service.publicar_alerta(alerta)

    return {"mensaje": "Atención guardada exitosamente", "id": atencion_id}


@app.put("/api/atenciones/{atencion_id}")
def actualizar_atencion_put(atencion_id: str, item: AtencionCreate):
    item.id = atencion_id
    return guardar_atencion(item)


@app.delete("/api/atenciones/reiniciar-operativo")
def reiniciar_atenciones_evento(_: str = Depends(exigir_clave_pmu)):
    """Permite al Super Usuario limpiar las atenciones al iniciar un nuevo evento real."""
    conn = get_connection()
    conn.execute("DELETE FROM atenciones;")
    conn.commit()
    conn.close()
    redis_service.invalidar_cache()
    return {"mensaje": "Atenciones reiniciadas para el nuevo operativo"}


@app.get("/api/logs")
def listar_logs(limite: int = 200):
    conn = get_connection()
    c = conn.cursor()
    c.execute("SELECT * FROM logs_auditoria ORDER BY rowid DESC LIMIT ?;", (limite,))
    rows = c.fetchall()
    conn.close()
    return [dict(r) for r in rows]


@app.post("/api/logs")
def registrar_log(item: LogCreate):
    conn = get_connection()
    c = conn.cursor()
    log_id = item.id or f"log-{int(time.time() * 1000)}-{uuid.uuid4().hex[:4]}"
    c.execute("""
        INSERT INTO logs_auditoria (id, timestamp, fecha, usuario, nombre_usuario, rol, accion, detalles, dispositivo)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);
    """, (
        log_id, item.timestamp, item.fecha, item.usuario, item.nombre_usuario,
        item.rol, item.accion, item.detalles, item.dispositivo or "Web"
    ))
    conn.commit()
    conn.close()
    return {"mensaje": "Log registrado exitosamente", "id": log_id}


# ==================== ANALÍTICA DUCKDB Y REPORTES ====================

@app.get("/api/analitica/resumen")
def analitica_resumen():
    cached = redis_service.get_cache_metricas()
    if cached:
        cached["fuente"] = "REDIS_CACHE"
        return cached

    try:
        resultado = analytics.obtener_resumen_operativo()
        resultado["fuente"] = "DUCKDB_COMPUTED"
        redis_service.set_cache_metricas(resultado, ttl_segundos=5)
        return resultado
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error en motor DuckDB: {str(e)}")


@app.get("/api/analitica/curva-horaria")
def analitica_curva():
    res = analytics.obtener_resumen_operativo()
    return res.get("curva_horaria", [])


@app.get("/api/analitica/sectores-calor")
def analitica_sectores():
    res = analytics.obtener_resumen_operativo()
    return res.get("sectores", [])


@app.get("/api/analitica/triage-distribucion")
def analitica_triage():
    res = analytics.obtener_resumen_operativo()
    return res.get("triage", {})


@app.get("/api/reportes/excel")
@app.get("/api/analitica/exportar-excel")
def descargar_reporte_excel():
    conn = get_connection()
    ev_row = conn.execute("SELECT nombre FROM evento LIMIT 1;").fetchone()
    conn.close()
    ev_slug = slug_seguro(ev_row[0] if ev_row else "SEPAM")
    nombre_descarga = f"Reporte_Oficial_SEPAM_{ev_slug}.xlsx"

    temp_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "exports")
    os.makedirs(temp_dir, exist_ok=True)
    archivo = os.path.join(temp_dir, nombre_descarga)
    analytics.generar_reporte_excel(archivo)
    return FileResponse(
        path=archivo,
        filename=nombre_descarga,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )


@app.get("/api/reportes/csv")
def descargar_reporte_csv():
    conn = get_connection()
    ev_row = conn.execute("SELECT nombre FROM evento LIMIT 1;").fetchone()
    conn.close()
    ev_slug = slug_seguro(ev_row[0] if ev_row else "SEPAM")
    nombre_descarga = f"Atenciones_Triage_SEPAM_{ev_slug}.csv"

    temp_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "exports")
    os.makedirs(temp_dir, exist_ok=True)
    archivo = os.path.join(temp_dir, nombre_descarga)
    analytics.generar_reporte_csv(archivo)
    return FileResponse(
        path=archivo,
        filename=nombre_descarga,
        media_type="text/csv"
    )


# ==================== RESPALDOS DE BD (DBEAVER / AUDITORÍA ADMIN) ====================

@app.get("/api/db/descargar")
def descargar_db_sqlite(_: str = Depends(exigir_clave_pmu)):
    if not os.path.exists(DB_PATH):
        raise HTTPException(status_code=404, detail="Base de datos sepam.db no encontrada")
    return FileResponse(
        path=DB_PATH,
        filename="sepam.db",
        media_type="application/x-sqlite3"
    )


@app.get("/api/db/descargar-redis-json")
def descargar_redis_json(_: str = Depends(exigir_clave_pmu)):
    volcado = {}
    if redis_service.is_online():
        for k in redis_service.client.keys("sepam:*"):
            tipo = redis_service.client.type(k)
            if tipo == "string":
                volcado[k] = redis_service.client.get(k)
            elif tipo == "list":
                volcado[k] = redis_service.client.lrange(k, 0, -1)
            elif tipo == "set":
                volcado[k] = list(redis_service.client.smembers(k))
    json_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "exports", "redis_sepam_backup.json")
    os.makedirs(os.path.dirname(json_path), exist_ok=True)
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(volcado, f, ensure_ascii=False, indent=2)
    return FileResponse(
        path=json_path,
        filename="redis_sepam_backup.json",
        media_type="application/json"
    )


# ==================== GESTIÓN DE RED Y QR ====================

@app.get("/api/red/diagnostico")
def obtener_diagnostico_red():
    try:
        return network_manager.diagnostico_red_completo()
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error al diagnosticar red: {str(e)}")


@app.get("/api/red/qr")
def obtener_qr(tipo: str = "local"):
    diag = network_manager.diagnostico_red_completo()
    if tipo == "nube":
        return {"url": diag["url_nube_brigadistas"], "qr_base64": diag["qr_nube_base64"], "tipo": "nube"}
    return {"url": diag["url_local_brigadistas"], "qr_base64": diag["qr_local_base64"], "tipo": "local"}


# ==================== SERVIR SPA LOCAL ====================

dist_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "dist", "sepam-mando-operativo", "browser")
if os.path.exists(dist_path):
    app.mount("/sepam", StaticFiles(directory=dist_path, html=True), name="sepam")


if __name__ == "__main__":
    print("Iniciando SEPAM Backend v3.1: SQLite WAL + DuckDB 1.5 + Redis 7 en puerto 8000...")
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=False)
