import os
import json
import time
import uuid
import re
import sqlite3
import asyncio
from datetime import datetime
from contextlib import asynccontextmanager
import uvicorn
from fastapi import FastAPI, HTTPException, Header, Depends, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, RedirectResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from typing import Optional, Dict, Any, List

from database import (
    get_connection,
    init_db,
    get_db_path,
    obtener_evento_activo_id,
    registrar_auditoria,
    verificar_integridad_auditoria
)
from security import hash_password, verify_password, crear_token_sesion, verificar_token_sesion
from realtime_hub import realtime_hub
import analytics
import network_manager
from redis_service import redis_service
import telegram_service

init_db()


@asynccontextmanager
async def lifespan(app: FastAPI):
    realtime_hub.bind_loop(asyncio.get_running_loop())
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
    title="SEPAM - Backend de Mando Operativo Enterprise",
    description="Arquitectura Políglota Plug & Play (v5.0): SQLite 3 WAL + DuckDB 1.5 OLAP + Redis 7 + SSE + Ionic APK",
    version="5.0.0",
    lifespan=lifespan
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


def exigir_clave_pmu(
    x_sepam_key: Optional[str] = Header(default=None),
    authorization: Optional[str] = Header(default=None)
):
    """Autoriza con clave temporal PMU (X-SEPAM-Key) o con Bearer Token firmado de SuperUsuario."""
    if authorization and authorization.lower().startswith("bearer "):
        tok = authorization.split(" ", 1)[1].strip()
        datos_tok = verificar_token_sesion(tok)
        if datos_tok and datos_tok.get("rol") in ("SUPER_ADMIN", "JEFE_OPERACIONES", "DIRECTOR_MEDICO"):
            return datos_tok["sub"]

    if x_sepam_key:
        valido, _, _, msj = telegram_service.verificar_clave(x_sepam_key)
        if valido:
            return x_sepam_key
        raise HTTPException(status_code=401, detail=msj)

    raise HTTPException(status_code=401, detail="Se requiere autorización activa del Puesto de Mando (X-SEPAM-Key o Bearer Token).")


def slug_seguro(texto: str) -> str:
    limpio = re.sub(r"[^A-Za-z0-9]+", "_", (texto or "SEPAM").strip()).strip("_")
    return limpio[:40] or "SEPAM"


def _merge_profundo_sin_nulos(base: Dict[str, Any], entrante: Dict[str, Any]) -> Dict[str, Any]:
    """
    Fusión granular libre de pérdida de campos para ediciones concurrentes:
    conserva datos previos (ej. signos vitales del médico ACV) si el brigadista envía campos parciales.
    """
    resultado = dict(base)
    for k, v in entrante.items():
        if v is None or v == "":
            continue
        if isinstance(v, dict) and isinstance(resultado.get(k), dict):
            resultado[k] = _merge_profundo_sin_nulos(resultado[k], v)
        else:
            resultado[k] = v
    return resultado


# ==================== MODELOS PYDANTIC ====================

class EventoCreateOrUpdate(BaseModel):
    id: Optional[str] = None
    nombre: str
    tipo: Optional[str] = "Evento Masivo"
    ciudad: str
    lugar: str
    fecha: str
    horario: str
    riesgo: str
    aforo_estimado: int
    activar: Optional[bool] = True


class LoginCredentials(BaseModel):
    usuario: str
    password: str


class AtencionCreate(BaseModel):
    id: Optional[str] = None
    codigo: str
    evento_id: Optional[str] = None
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
    passwordTemporal: Optional[str] = ""
    rol: str
    sectorActualId: str
    sectorNombre: str
    estado: str = "DISPONIBLE"
    atencionActualId: Optional[str] = None
    telefono: str
    activo: bool = True


class LimpiarOperativoPayload(BaseModel):
    archivar_antes: Optional[bool] = False
    motivo: Optional[str] = "Reinicio operativo solicitado desde Puesto de Mando"


class GenerarQrOnboardingPayload(BaseModel):
    duracion_horas: Optional[int] = 12
    creado_por: Optional[str] = "Administrador PMU"


class RegistrarBrigadistaQrPayload(BaseModel):
    token: Optional[str] = ""
    personal_id: Optional[str] = None
    nombre: str
    cedula: Optional[str] = ""
    telefono: Optional[str] = "0990000000"
    rol: Optional[str] = "PARAMEDICO_CAMPO"
    sector_id: Optional[str] = "sec-a"
    sector_nombre: Optional[str] = "ZONA A - GRADAS"
    dispositivo: Optional[str] = "App Móvil Ionic / QR"


class HeartbeatBrigadistaPayload(BaseModel):
    brigadista_id: str
    nombre: str
    rol: Optional[str] = "PARAMEDICO_CAMPO"
    sector_id: Optional[str] = ""
    sector_nombre: Optional[str] = ""
    estado: Optional[str] = "DISPONIBLE"
    modo: Optional[str] = "IONIC_APP"


# ==================== ESTADO Y STREAM SSE EN TIEMPO REAL ====================

@app.get("/")
def raiz():
    dist_path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "dist", "sepam-mando-operativo", "browser")
    if os.path.exists(os.path.join(dist_path, "index.html")):
        return RedirectResponse(url="/sepam/")
    return {
        "sistema": "SEPAM - Mando Operativo Enterprise",
        "arquitectura": "Plug & Play Políglota (SQLite WAL + DuckDB 1.5 + Redis 7 + SSE + Ionic APK)",
        "version": "5.0.0",
        "estado": "OPERACIONAL"
    }


@app.get("/api/estado")
def estado():
    conn = get_connection()
    c = conn.cursor()
    ev_id = obtener_evento_activo_id(c)
    c.execute("SELECT nombre FROM eventos WHERE id = ? LIMIT 1;", (ev_id,))
    evento_row = c.fetchone()
    evento_nombre = evento_row[0] if evento_row else "Sin evento"
    c.execute("SELECT COUNT(*) FROM atenciones WHERE evento_id = ?;", (ev_id,))
    total_atenciones = c.fetchone()[0]
    c.execute("SELECT COUNT(*) FROM logs_auditoria;")
    total_logs = c.fetchone()[0]
    conn.close()

    redis_info = redis_service.get_info()
    brigadistas_activos = redis_service.listar_brigadistas_en_linea()

    return {
        "status": "ONLINE",
        "version": "5.0.0",
        "evento_activo_id": ev_id,
        "evento_activo": evento_nombre,
        "total_atenciones": total_atenciones,
        "total_logs": total_logs,
        "clientes_sse": realtime_hub.clientes_conectados,
        "brigadistas_en_linea": len(brigadistas_activos),
        "motores": {
            "oltp": "SQLite 3 (WAL + SHA256 Audit)",
            "olap": "DuckDB 1.5 (Pareto + Funnel)",
            "nosql": f"Redis 7 ({redis_info.get('estado', 'OFFLINE')})",
            "realtime": "SSE Push Stream (<20ms)"
        },
        "redis": redis_info
    }


@app.get("/api/stream")
async def stream_tiempo_real(request: Request):
    """Stream Server-Sent Events (SSE) libre de buffering para actualizaciones instantáneas."""
    cola = realtime_hub.subscribe()

    async def event_generator():
        try:
            saludo = json.dumps({"conectado": True, "timestamp": int(time.time() * 1000)})
            yield f"event: conectado\ndata: {saludo}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    mensaje = await asyncio.wait_for(cola.get(), timeout=15.0)
                    yield mensaje
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            realtime_hub.unsubscribe(cola)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no"
        }
    )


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
    realtime_hub.broadcast("alerta_critica", alerta_prueba)
    return {"mensaje": "Alerta de prueba emitida", "exito": enviado, "alerta": alerta_prueba}


# ==================== AUTENTICACIÓN CRIPTOGRÁFICA Y TELEGRAM ====================

@app.post("/api/auth/login")
def login_usuario(cred: LoginCredentials, request: Request):
    """Autenticación individual con PBKDF2-HMAC-SHA256, Rate-Limit Redis y auditoría SHA-256."""
    ip_cli = request.client.host if request.client else "local"
    if not redis_service.verificar_rate_limit(f"login:{ip_cli}", max_intentos=15, ventana_segundos=300):
        registrar_auditoria(
            usuario=cred.usuario.strip(),
            nombre_usuario="Bloqueo Rate-Limit",
            rol="DESCONOCIDO",
            modulo="SEGURIDAD",
            severidad="CRITICO",
            accion="RATE_LIMIT_AUTH",
            detalles=f"Demasiados intentos fallidos desde {ip_cli}",
            ip_origen=ip_cli
        )
        raise HTTPException(status_code=429, detail="Demasiados intentos. Espera 5 minutos.")

    u = cred.usuario.strip().lower()
    p = cred.password.strip()

    conn = get_connection()
    c = conn.cursor()

    # 1. Buscar en Super Usuarios
    c.execute("SELECT * FROM superusuarios WHERE lower(usuario) = ? OR lower(email) = ?;", (u, u))
    su = c.fetchone()
    if su and verify_password(p, su["password_hash"]):
        conn.close()
        redis_service.limpiar_rate_limit(f"login:{ip_cli}")
        token = crear_token_sesion(sub=su["usuario"], rol=su["rol"], nombre=su["nombre"])
        registrar_auditoria(
            usuario=su["usuario"],
            nombre_usuario=su["nombre"],
            rol=su["rol"],
            modulo="SEGURIDAD",
            severidad="SEGURIDAD",
            accion="LOGIN_EXITOSO",
            detalles=f"Sesión iniciada con verificación PBKDF2-SHA256 ({su['rol']})",
            ip_origen=ip_cli
        )
        return {
            "autenticado": True,
            "token": token,
            "tipo": "SUPER_USUARIO",
            "usuario": {
                "id": su["id"],
                "nombre": su["nombre"],
                "usuario": su["usuario"],
                "rol": su["rol"],
                "telefono": su["telefono"],
                "email": su["email"]
            }
        }

    # 2. Buscar en Personal Operativo / Brigadistas
    c.execute("SELECT * FROM personal WHERE lower(usuario) = ? OR lower(nombre) = ?;", (u, u))
    pm = c.fetchone()
    conn.close()
    if pm and verify_password(p, pm["password_hash"] or ""):
        redis_service.limpiar_rate_limit(f"login:{ip_cli}")
        token = crear_token_sesion(sub=pm["usuario"], rol=pm["rol"], nombre=pm["nombre"])
        registrar_auditoria(
            usuario=pm["usuario"],
            nombre_usuario=pm["nombre"],
            rol=pm["rol"],
            modulo="SEGURIDAD",
            severidad="INFO",
            accion="LOGIN_BRIGADISTA",
            detalles=f"Ingreso operativo en zona {pm['sector_nombre']}",
            dispositivo="App Móvil / Web",
            ip_origen=ip_cli
        )
        return {
            "autenticado": True,
            "token": token,
            "tipo": "PARAMEDICO",
            "usuario": {
                "id": pm["id"],
                "nombre": pm["nombre"],
                "usuario": pm["usuario"],
                "rol": pm["rol"],
                "sectorActualId": pm["sector_actual_id"],
                "sectorNombre": pm["sector_nombre"],
                "estado": pm["estado"],
                "telefono": pm["telefono"],
                "activo": bool(pm["activo"])
            }
        }

    registrar_auditoria(
        usuario=u or "anonimo",
        nombre_usuario="Intento Fallido",
        rol="NO_AUTENTICADO",
        modulo="SEGURIDAD",
        severidad="WARN",
        accion="LOGIN_FALLIDO",
        detalles=f"Credenciales inválidas para usuario '{u}'",
        ip_origen=ip_cli
    )
    raise HTTPException(status_code=401, detail="Credenciales incorrectas.")


@app.post("/api/auth/verificar-key")
def verificar_key(item: ClaveVerificar, request: Request):
    ip_cli = request.client.host if request.client else "local"
    if not redis_service.verificar_rate_limit(f"key:{ip_cli}", max_intentos=20, ventana_segundos=300):
        return {"valido": False, "mensaje": "Demasiados intentos fallidos. Espera 5 minutos.", "expira_en_segundos": 0}

    valido, ttl, datos, msj = telegram_service.verificar_clave(item.key)
    if not valido:
        registrar_auditoria(
            usuario="pmu.gatekeeper",
            nombre_usuario="Gatekeeper PMU",
            rol="SEGURIDAD",
            modulo="SEGURIDAD",
            severidad="WARN",
            accion="CLAVE_RECHAZADA",
            detalles=f"Intento fallido de clave PMU desde {ip_cli}",
            ip_origen=ip_cli
        )
        return {"valido": False, "mensaje": msj, "expira_en_segundos": 0}

    redis_service.limpiar_rate_limit(f"key:{ip_cli}")
    token = crear_token_sesion(sub="pmu.key", rol="SUPER_ADMIN", nombre="Mando PMU", ttl_segundos=ttl)
    es_maestra = item.key.strip() == telegram_service.MASTER_EMERGENCY_KEY
    registrar_auditoria(
        usuario="pedro.zavala" if es_maestra else "pmu.telegram",
        nombre_usuario="Director de Operaciones (Clave Maestra)" if es_maestra else "SuperAdmin vía Telegram",
        rol="SUPER_ADMIN",
        modulo="SEGURIDAD",
        severidad="SEGURIDAD",
        accion="DESBLOQUEO_PMU",
        detalles="Acceso autorizado con Clave Maestra permanente" if es_maestra else f"Acceso autorizado con clave temporal 2h (TTL {ttl}s)",
        ip_origen=ip_cli
    )
    return {
        "valido": True,
        "mensaje": msj,
        "expira_en_segundos": ttl,
        "expira_at_timestamp": datos.get("expira_at_timestamp") if datos else int((time.time() + ttl) * 1000),
        "hora_expira": datos.get("hora_expira", "2 horas"),
        "clave": item.key.strip(),
        "token": token,
        "datos": datos
    }


@app.post("/api/auth/verificar-pin")
def verificar_pin(item: PinDirectorVerificar, request: Request):
    ip_cli = request.client.host if request.client else "local"
    if not redis_service.verificar_rate_limit(f"pin:{ip_cli}", max_intentos=12, ventana_segundos=300):
        return {"valido": False, "mensaje": "Demasiados intentos de PIN. Espera 5 minutos.", "expira_en_segundos": 0}

    valido, info, msj = telegram_service.verificar_pin_director(item.pin)
    if not valido or not info:
        registrar_auditoria(
            usuario="direccion.pin",
            nombre_usuario="Contingencia PIN",
            rol="SEGURIDAD",
            modulo="SEGURIDAD",
            severidad="WARN",
            accion="PIN_FALLIDO",
            detalles=f"PIN de contingencia incorrecto desde {ip_cli}",
            ip_origen=ip_cli
        )
        return {"valido": False, "mensaje": msj, "expira_en_segundos": 0}

    redis_service.limpiar_rate_limit(f"pin:{ip_cli}")
    token = crear_token_sesion(sub="director.pin", rol="JEFE_OPERACIONES", nombre="Dirección PMU", ttl_segundos=info["duracion_segundos"])
    registrar_auditoria(
        usuario="direccion.pmu",
        nombre_usuario="Dirección Operativa",
        rol="JEFE_OPERACIONES",
        modulo="SEGURIDAD",
        severidad="SEGURIDAD",
        accion="DESBLOQUEO_PIN_DIRECCION",
        detalles="Acceso al Puesto de Mando desbloqueado con PIN de Contingencia",
        ip_origen=ip_cli
    )
    return {
        "valido": True,
        "mensaje": msj,
        "expira_en_segundos": info["duracion_segundos"],
        "expira_at_timestamp": info["expira_at_timestamp"],
        "hora_expira": info["hora_expira"],
        "clave": info["clave"],
        "token": token,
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
    return {"mensaje": "Token de Telegram configurado exitosamente", "activo": telegram_service.telegram_bot.activo}


# ==================== GESTIÓN MULTIEVENTO CON HISTORIAL AISLADO ====================

def _sincronizar_evento_legacy(cursor: sqlite3.Cursor, ev_id: str):
    cursor.execute("SELECT * FROM eventos WHERE id = ?;", (ev_id,))
    ev = cursor.fetchone()
    if ev:
        cursor.execute("DELETE FROM evento;")
        cursor.execute("""
            INSERT INTO evento (id, nombre, tipo, ciudad, lugar, fecha, horario, riesgo, aforo_estimado)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);
        """, (ev["id"], ev["nombre"], ev["tipo"], ev["ciudad"], ev["lugar"], ev["fecha"], ev["horario"], ev["riesgo"], ev["aforo_estimado"]))


@app.get("/api/eventos")
def listar_eventos():
    """Devuelve todos los eventos (activo e históricos archivados) con conteo real de pacientes."""
    conn = get_connection()
    c = conn.cursor()
    c.execute("""
        SELECT e.*,
               (SELECT COUNT(*) FROM atenciones a WHERE a.evento_id = e.id) as total_atenciones,
               (SELECT COUNT(*) FROM atenciones a WHERE a.evento_id = e.id AND a.triage_color = 'ROJO') as total_rojos
        FROM eventos e
        ORDER BY CASE WHEN e.estado = 'ACTIVO' THEN 0 ELSE 1 END, e.creado_en DESC;
    """)
    rows = [dict(r) for r in c.fetchall()]
    conn.close()
    return rows


@app.get("/api/evento")
def obtener_evento():
    conn = get_connection()
    c = conn.cursor()
    ev_id = obtener_evento_activo_id(c)
    c.execute("SELECT * FROM eventos WHERE id = ? LIMIT 1;", (ev_id,))
    row = c.fetchone()
    conn.close()
    if not row:
        raise HTTPException(status_code=404, detail="No hay evento configurado")
    return dict(row)


@app.post("/api/evento")
def actualizar_evento_activo(data: EventoCreateOrUpdate, _: str = Depends(exigir_clave_pmu)):
    """Actualiza los metadatos del evento actualmente activo."""
    conn = get_connection()
    c = conn.cursor()
    ev_id = data.id or obtener_evento_activo_id(c)
    c.execute("""
        UPDATE eventos SET
            nombre = ?, tipo = ?, ciudad = ?, lugar = ?,
            fecha = ?, horario = ?, riesgo = ?, aforo_estimado = ?
        WHERE id = ?;
    """, (data.nombre, data.tipo or "Evento Masivo", data.ciudad, data.lugar, data.fecha, data.horario, data.riesgo, data.aforo_estimado, ev_id))
    _sincronizar_evento_legacy(c, ev_id)
    conn.commit()
    c.execute("SELECT * FROM eventos WHERE id = ?;", (ev_id,))
    actualizado = dict(c.fetchone())
    conn.close()

    redis_service.invalidar_cache()
    realtime_hub.broadcast("evento_cambiado", actualizado)
    return {"mensaje": "Evento actualizado exitosamente", "evento": actualizado}


@app.post("/api/eventos")
def crear_nuevo_evento(data: EventoCreateOrUpdate, _: str = Depends(exigir_clave_pmu)):
    """Crea un nuevo operativo aislado archivando automáticamente el anterior sin perder su historial."""
    nuevo_id = data.id or f"evt-{int(time.time())}"
    ahora = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    conn = get_connection()
    c = conn.cursor()
    if data.activar:
        c.execute("UPDATE eventos SET estado = 'CERRADO' WHERE estado = 'ACTIVO';")

    estado_ev = "ACTIVO" if data.activar else "CERRADO"
    c.execute("""
        INSERT INTO eventos (id, nombre, tipo, ciudad, lugar, fecha, horario, riesgo, aforo_estimado, estado, creado_en)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);
    """, (
        nuevo_id, data.nombre, data.tipo or "Evento Masivo", data.ciudad,
        data.lugar, data.fecha, data.horario, data.riesgo, data.aforo_estimado,
        estado_ev, ahora
    ))
    if data.activar:
        _sincronizar_evento_legacy(c, nuevo_id)
        # Liberar estado de brigadistas y ambulancias para el nuevo operativo
        c.execute("UPDATE personal SET estado = 'DISPONIBLE', atencion_actual_id = NULL;")
        c.execute("UPDATE ambulancias SET estado = 'DISPONIBLE', hospital_actual = '';")

    conn.commit()
    c.execute("SELECT * FROM eventos WHERE id = ?;", (nuevo_id,))
    creado = dict(c.fetchone())
    conn.close()

    redis_service.invalidar_cache()
    realtime_hub.broadcast("evento_cambiado", creado)
    return {"mensaje": "Nuevo operativo creado y activado", "evento": creado}


@app.post("/api/eventos/{evento_id}/activar")
def activar_evento_historico(evento_id: str, _: str = Depends(exigir_clave_pmu)):
    """Permite cambiar el contexto activo hacia cualquier evento registrado."""
    conn = get_connection()
    c = conn.cursor()
    c.execute("SELECT * FROM eventos WHERE id = ?;", (evento_id,))
    existe = c.fetchone()
    if not existe:
        conn.close()
        raise HTTPException(status_code=404, detail="Evento no encontrado")

    c.execute("UPDATE eventos SET estado = 'CERRADO';")
    c.execute("UPDATE eventos SET estado = 'ACTIVO' WHERE id = ?;", (evento_id,))
    _sincronizar_evento_legacy(c, evento_id)
    conn.commit()
    c.execute("SELECT * FROM eventos WHERE id = ?;", (evento_id,))
    activo = dict(c.fetchone())
    conn.close()

    redis_service.invalidar_cache()
    realtime_hub.broadcast("evento_cambiado", activo)
    return {"mensaje": f"Operativo {activo['nombre']} activado", "evento": activo}


# ==================== RECURSOS OPERATIVOS PERSISTENTES ====================

def _leer_recursos_db() -> Dict[str, Any]:
    conn = get_connection()
    c = conn.cursor()

    c.execute("SELECT * FROM sectores ORDER BY codigo ASC;")
    sectores = [
        {"id": r["id"], "codigo": r["codigo"], "nombre": r["nombre"], "capacidadPersonal": r["capacidad_personal"]}
        for r in c.fetchall()
    ]

    c.execute("SELECT * FROM acvs ORDER BY codigo ASC;")
    acvs = [
        {
            "id": r["id"], "codigo": r["codigo"], "nombre": r["nombre"],
            "ubicacion": r["ubicacion"], "encargado": r["encargado"],
            "capacidadCamillas": r["capacidad_camillas"], "activo": bool(r["activo"])
        }
        for r in c.fetchall()
    ]

    c.execute("SELECT * FROM ambulancias ORDER BY codigo ASC;")
    ambulancias = [
        {
            "id": r["id"], "codigo": r["codigo"], "placa": r["placa"], "tipo": r["tipo"],
            "paramedicoResponsable": r["paramedico_responsable"], "conductor": r["conductor"] or "",
            "estado": r["estado"], "hospitalActual": r["hospital_actual"] or "", "activo": bool(r["activo"])
        }
        for r in c.fetchall()
    ]

    c.execute("SELECT * FROM personal ORDER BY id ASC;")
    personal = [
        {
            "id": r["id"], "nombre": r["nombre"], "usuario": r["usuario"],
            "passwordTemporal": "••••••••",
            "rol": r["rol"], "sectorActualId": r["sector_actual_id"], "sectorNombre": r["sector_nombre"],
            "estado": r["estado"], "atencionActualId": r["atencion_actual_id"],
            "telefono": r["telefono"], "activo": bool(r["activo"])
        }
        for r in c.fetchall()
    ]

    conn.close()
    return {"sectores": sectores, "acvs": acvs, "ambulancias": ambulancias, "personal": personal}


@app.get("/api/recursos")
def obtener_recursos():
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
    realtime_hub.broadcast("recursos_actualizados", {"tipo": "sectores"})
    return {"mensaje": "Sector guardado", "id": sec_id}


@app.delete("/api/sectores/{sec_id}")
def eliminar_sector(sec_id: str, _: str = Depends(exigir_clave_pmu)):
    conn = get_connection()
    conn.execute("DELETE FROM sectores WHERE id = ?;", (sec_id,))
    conn.commit()
    conn.close()
    realtime_hub.broadcast("recursos_actualizados", {"tipo": "sectores"})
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
    realtime_hub.broadcast("recursos_actualizados", {"tipo": "acvs"})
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
    realtime_hub.broadcast("recursos_actualizados", {"tipo": "acvs"})
    return {"mensaje": f"{len(items)} puestos ACV guardados"}


@app.delete("/api/acvs/{acv_id}")
def eliminar_acv(acv_id: str, _: str = Depends(exigir_clave_pmu)):
    conn = get_connection()
    conn.execute("DELETE FROM acvs WHERE id = ?;", (acv_id,))
    conn.commit()
    conn.close()
    realtime_hub.broadcast("recursos_actualizados", {"tipo": "acvs"})
    return {"mensaje": "ACV eliminado"}


@app.post("/api/ambulancias")
def guardar_ambulancia(item: AmbulanciaPayload):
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
    realtime_hub.broadcast("recursos_actualizados", {"tipo": "ambulancias"})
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
    realtime_hub.broadcast("recursos_actualizados", {"tipo": "ambulancias"})
    return {"mensaje": f"{len(items)} ambulancias guardadas"}


@app.delete("/api/ambulancias/{amb_id}")
def eliminar_ambulancia(amb_id: str, _: str = Depends(exigir_clave_pmu)):
    conn = get_connection()
    conn.execute("DELETE FROM ambulancias WHERE id = ?;", (amb_id,))
    conn.commit()
    conn.close()
    realtime_hub.broadcast("recursos_actualizados", {"tipo": "ambulancias"})
    return {"mensaje": "Ambulancia eliminada"}


def _upsert_personal_seguro(conn, item: ParamedicoPayload) -> str:
    p_id = item.id or f"param-{uuid.uuid4().hex[:6]}"
    c = conn.cursor()
    c.execute("SELECT password_hash FROM personal WHERE id = ?;", (p_id,))
    existente = c.fetchone()

    raw_pwd = (item.passwordTemporal or "").strip()
    # Solo recalcular hash si el admin escribió una clave nueva real (distinta de máscara ••••••••)
    if raw_pwd and raw_pwd != "••••••••":
        pwd_hash = hash_password(raw_pwd)
    elif existente and existente["password_hash"]:
        pwd_hash = existente["password_hash"]
    else:
        pwd_hash = hash_password("sepam2026*")

    c.execute(
        """INSERT OR REPLACE INTO personal (
            id, nombre, usuario, password_temporal, password_hash, rol,
            sector_actual_id, sector_nombre, estado, atencion_actual_id, telefono, activo
        ) VALUES (?, ?, ?, '••••••••', ?, ?, ?, ?, ?, ?, ?, ?);""",
        (
            p_id, item.nombre, item.usuario, pwd_hash, item.rol,
            item.sectorActualId, item.sectorNombre, item.estado,
            item.atencionActualId, item.telefono, 1 if item.activo else 0
        )
    )
    return p_id


@app.post("/api/personal")
def guardar_personal(item: ParamedicoPayload):
    conn = get_connection()
    p_id = _upsert_personal_seguro(conn, item)
    conn.commit()
    conn.close()
    realtime_hub.broadcast("recursos_actualizados", {"tipo": "personal"})
    return {"mensaje": "Personal guardado con hash criptográfico", "id": p_id}


@app.post("/api/personal/lote")
def importar_personal_lote(items: List[ParamedicoPayload], _: str = Depends(exigir_clave_pmu)):
    conn = get_connection()
    for item in items:
        _upsert_personal_seguro(conn, item)
    conn.commit()
    conn.close()
    realtime_hub.broadcast("recursos_actualizados", {"tipo": "personal"})
    return {"mensaje": f"{len(items)} brigadistas guardados con hash seguro"}


@app.delete("/api/personal/{p_id}")
def eliminar_personal(p_id: str, _: str = Depends(exigir_clave_pmu)):
    conn = get_connection()
    conn.execute("DELETE FROM personal WHERE id = ?;", (p_id,))
    conn.commit()
    conn.close()
    realtime_hub.broadcast("recursos_actualizados", {"tipo": "personal"})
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
    conn.execute("""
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

    realtime_hub.broadcast("config_ui_actualizada", {"timestamp": ahora})
    return {"mensaje": "Diseño del Puesto de Mando sincronizado en servidor", "timestamp": ahora}


# ==================== ATENCIONES CON MERGE CONCURRENTE GRANULAR ====================

@app.get("/api/atenciones")
def listar_atenciones(evento_id: Optional[str] = None):
    conn = get_connection()
    c = conn.cursor()
    ev_id = evento_id or obtener_evento_activo_id(c)
    c.execute("SELECT * FROM atenciones WHERE evento_id = ? ORDER BY timestamp DESC;", (ev_id,))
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

    ev_id = item.evento_id or obtener_evento_activo_id(c)
    atencion_id = item.id or f"at-{int(time.time() * 1000)}"
    color_seguro = (item.triage_color or "VERDE").upper()
    if color_seguro not in ("ROJO", "AMARILLO", "VERDE", "NEGRO"):
        color_seguro = "VERDE"

    c.execute("SELECT * FROM atenciones WHERE id = ?;", (atencion_id,))
    existente = c.fetchone()

    if existente:
        prev_detalles = {}
        if existente["detalles_json"]:
            try:
                prev_detalles = json.loads(existente["detalles_json"])
            except Exception:
                prev_detalles = {}
        detalles_fusionados = _merge_profundo_sin_nulos(prev_detalles, item.detalles or {})
        detalles_str = json.dumps(detalles_fusionados, ensure_ascii=False)
        nueva_version = int(existente["version"] or 1) + 1

        pac_nombre = item.paciente_nombre if item.paciente_nombre != "No identificado" else (existente["paciente_nombre"] or "No identificado")
        pac_edad = item.paciente_edad if item.paciente_edad else (existente["paciente_edad"] or 0)
        amb_cod = item.ambulancia_codigo or existente["ambulancia_codigo"] or ""
        hosp = item.hospital or existente["hospital"] or ""

        c.execute("""
            UPDATE atenciones SET
                codigo = ?, evento_id = ?, timestamp = ?, fecha = ?,
                sector_id = ?, sector_nombre = ?, paramedico_id = ?, paramedico_nombre = ?,
                triage_color = ?, paciente_nombre = ?, paciente_edad = ?, paciente_genero = ?,
                motivo = ?, derivacion = ?, ambulancia_codigo = ?, hospital = ?,
                detalles_json = ?, version = ?
            WHERE id = ?;
        """, (
            item.codigo, ev_id, item.timestamp, item.fecha,
            item.sector_id or existente["sector_id"], item.sector_nombre or existente["sector_nombre"],
            item.paramedico_id or existente["paramedico_id"], item.paramedico_nombre or existente["paramedico_nombre"],
            color_seguro, pac_nombre, pac_edad, item.paciente_genero or existente["paciente_genero"],
            item.motivo or existente["motivo"], item.derivacion or existente["derivacion"],
            amb_cod, hosp, detalles_str, nueva_version, atencion_id
        ))
    else:
        nueva_version = 1
        detalles_fusionados = item.detalles or {}
        detalles_str = json.dumps(detalles_fusionados, ensure_ascii=False)
        c.execute("""
            INSERT INTO atenciones (
                id, codigo, evento_id, timestamp, fecha, sector_id, sector_nombre,
                paramedico_id, paramedico_nombre, triage_color, paciente_nombre,
                paciente_edad, paciente_genero, motivo, derivacion, ambulancia_codigo,
                hospital, detalles_json, version
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1);
        """, (
            atencion_id, item.codigo, ev_id, item.timestamp, item.fecha,
            item.sector_id, item.sector_nombre, item.paramedico_id, item.paramedico_nombre,
            color_seguro, item.paciente_nombre, item.paciente_edad, item.paciente_genero,
            item.motivo, item.derivacion, item.ambulancia_codigo, item.hospital, detalles_str
        ))

    conn.commit()
    conn.close()

    redis_service.invalidar_cache()

    realtime_hub.broadcast("atencion_actualizada", {
        "id": atencion_id,
        "codigo": item.codigo,
        "evento_id": ev_id,
        "version": nueva_version,
        "triage_color": color_seguro
    })

    if color_seguro in ["ROJO", "AMARILLO"] or item.derivacion == "AMBULANCIA":
        alerta = {
            "id": f"{atencion_id}-v{nueva_version}",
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
        realtime_hub.broadcast("alerta_critica", alerta)

    return {"mensaje": "Atención guardada exitosamente", "id": atencion_id, "version": nueva_version}


@app.put("/api/atenciones/{atencion_id}")
def actualizar_atencion_put(atencion_id: str, item: AtencionCreate):
    item.id = atencion_id
    return guardar_atencion(item)


@app.delete("/api/atenciones/reiniciar-operativo")
def reiniciar_atenciones_evento(evento_id: Optional[str] = None, actor: str = Depends(exigir_clave_pmu)):
    conn = get_connection()
    c = conn.cursor()
    ev_id = evento_id or obtener_evento_activo_id(c)
    c.execute("SELECT COUNT(*) FROM atenciones WHERE evento_id = ?;", (ev_id,))
    total_prev = c.fetchone()[0]
    c.execute("DELETE FROM atenciones WHERE evento_id = ?;", (ev_id,))
    c.execute("UPDATE personal SET estado = 'DISPONIBLE', atencion_actual_id = NULL;")
    c.execute("UPDATE ambulancias SET estado = 'DISPONIBLE', hospital_actual = '';")
    conn.commit()
    conn.close()
    redis_service.limpiar_estado_operativo()
    registrar_auditoria(
        usuario=actor,
        nombre_usuario="Administrador PMU",
        rol="SUPER_ADMIN",
        modulo="OPERATIVO",
        severidad="WARN",
        accion="LIMPIEZA_TOTAL_DASHBOARD",
        detalles=f"Dashboard reiniciado a cero en evento {ev_id} ({total_prev} fichas depuradas y flota liberada)",
        evento_id=ev_id
    )
    realtime_hub.broadcast("atenciones_reiniciadas", {"evento_id": ev_id})
    realtime_hub.broadcast("recursos_actualizados", {"tipo": "todos"})
    return {"mensaje": "Dashboard limpiado y unidades liberadas", "evento_id": ev_id, "depuradas": total_prev}


@app.post("/api/operativo/limpiar")
def limpiar_dashboard_completo(payload: Optional[LimpiarOperativoPayload] = None, actor: str = Depends(exigir_clave_pmu)):
    """
    Limpia por completo el Dashboard activo (o archiva previamente una copia histórica si archivar_antes=True),
    libera todo el personal/ambulancias a DISPONIBLE, depura alertas Redis y notifica vía SSE a todas las pantallas.
    """
    archivar = bool(payload and payload.archivar_antes)
    motivo = (payload.motivo if payload and payload.motivo else "Limpieza integral del Dashboard desde PMU")

    conn = get_connection()
    c = conn.cursor()
    ev_id = obtener_evento_activo_id(c)
    c.execute("SELECT * FROM eventos WHERE id = ?;", (ev_id,))
    ev_actual = c.fetchone()
    c.execute("SELECT COUNT(*) FROM atenciones WHERE evento_id = ?;", (ev_id,))
    total_prev = c.fetchone()[0]

    evento_archivado_id = None
    if archivar and ev_actual and total_prev > 0:
        evento_archivado_id = f"arch-{int(time.time())}"
        ahora_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        c.execute("""
            INSERT INTO eventos (id, nombre, tipo, ciudad, lugar, fecha, horario, riesgo, aforo_estimado, estado, creado_en)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'CERRADO', ?);
        """, (
            evento_archivado_id,
            f"{ev_actual['nombre']} (Respaldo {datetime.now().strftime('%d/%m %H:%M')})",
            ev_actual["tipo"], ev_actual["ciudad"], ev_actual["lugar"],
            ev_actual["fecha"], ev_actual["horario"], ev_actual["riesgo"],
            ev_actual["aforo_estimado"], ahora_str
        ))
        c.execute("UPDATE atenciones SET evento_id = ? WHERE evento_id = ?;", (evento_archivado_id, ev_id))
    else:
        c.execute("DELETE FROM atenciones WHERE evento_id = ?;", (ev_id,))

    c.execute("UPDATE personal SET estado = 'DISPONIBLE', atencion_actual_id = NULL;")
    c.execute("UPDATE ambulancias SET estado = 'DISPONIBLE', hospital_actual = '';")
    conn.commit()
    conn.close()

    redis_service.limpiar_estado_operativo()
    detalle_audit = (
        f"{motivo}. {total_prev} atenciones archivadas en '{evento_archivado_id}' y contadores en cero."
        if evento_archivado_id
        else f"{motivo}. {total_prev} atenciones eliminadas del operativo activo y flota puesta en DISPONIBLE."
    )
    registrar_auditoria(
        usuario=actor,
        nombre_usuario="Administrador PMU",
        rol="SUPER_ADMIN",
        modulo="OPERATIVO",
        severidad="WARN",
        accion="LIMPIEZA_TOTAL_DASHBOARD",
        detalles=detalle_audit,
        evento_id=ev_id
    )
    realtime_hub.broadcast("atenciones_reiniciadas", {"evento_id": ev_id, "archivado_en": evento_archivado_id})
    realtime_hub.broadcast("recursos_actualizados", {"tipo": "todos"})
    return {
        "mensaje": "Dashboard reiniciado exitosamente",
        "evento_id": ev_id,
        "atenciones_procesadas": total_prev,
        "evento_archivado_id": evento_archivado_id
    }


# ==================== ENROLAMIENTO PLUG & PLAY VÍA QR + PRESENCIA REDIS ====================

@app.post("/api/onboarding/generar-qr")
def generar_pase_qr_brigadistas(payload: Optional[GenerarQrOnboardingPayload] = None, actor: str = Depends(exigir_clave_pmu)):
    """Genera un Pase QR Plug & Play para que los brigadistas escaneen desde su celular/APK y se auto-enrolen."""
    horas = max(1, min(72, int(payload.duracion_horas if payload and payload.duracion_horas else 12)))
    ttl = horas * 3600
    codigo = f"OP-{uuid.uuid4().hex[:6].upper()}"
    ahora_ts = int(time.time())
    ahora_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

    conn = get_connection()
    c = conn.cursor()
    ev_id = obtener_evento_activo_id(c)
    c.execute("SELECT * FROM eventos WHERE id = ?;", (ev_id,))
    ev_row = c.fetchone()
    evento_nombre = ev_row["nombre"] if ev_row else "OPERATIVO SEPAM"

    c.execute("""
        INSERT OR REPLACE INTO tokens_enrolamiento (token, evento_id, creado_por, creado_en, expira_ts, usos, activo)
        VALUES (?, ?, ?, ?, ?, 0, 1);
    """, (codigo, ev_id, actor, ahora_str, ahora_ts + ttl))
    conn.commit()
    conn.close()

    datos_token = {
        "token": codigo,
        "evento_id": ev_id,
        "evento_nombre": evento_nombre,
        "creado_por": actor,
        "creado_en": ahora_str,
        "duracion_horas": horas
    }
    redis_service.guardar_token_onboarding(codigo, datos_token, ttl_segundos=ttl)

    diag = network_manager.diagnostico_red_completo()
    sep_nube = "&" if "?" in diag["url_nube_brigadistas"] else "?"
    sep_loc = "&" if "?" in diag["url_local_brigadistas"] else "?"
    url_nube = f"{diag['url_nube_brigadistas']}{sep_nube}enrolar={codigo}"
    url_local = f"{diag['url_local_brigadistas']}{sep_loc}enrolar={codigo}"

    registrar_auditoria(
        usuario=actor,
        nombre_usuario="Administrador PMU",
        rol="SUPER_ADMIN",
        modulo="ONBOARDING",
        severidad="SEGURIDAD",
        accion="GENERACION_PASE_QR",
        detalles=f"Pase QR de brigadistas '{codigo}' generado para operativo '{evento_nombre}' ({horas}h)",
        evento_id=ev_id
    )

    return {
        "token": codigo,
        "evento_id": ev_id,
        "evento_nombre": evento_nombre,
        "expira_en_horas": horas,
        "url_nube_onboarding": url_nube,
        "qr_nube_base64": network_manager.generar_qr_base64(url_nube),
        "url_local_onboarding": url_local,
        "qr_local_base64": network_manager.generar_qr_base64(url_local)
    }


def _validar_token_enrolamiento(token: str) -> Optional[Dict[str, Any]]:
    tok = (token or "").strip().upper()
    if not tok:
        return None
    en_redis = redis_service.obtener_token_onboarding(tok)
    if en_redis:
        return en_redis
    conn = get_connection()
    c = conn.cursor()
    c.execute("SELECT * FROM tokens_enrolamiento WHERE token = ? AND activo = 1;", (tok,))
    row = c.fetchone()
    conn.close()
    if row and int(row["expira_ts"]) >= int(time.time()):
        return dict(row)
    return None


@app.get("/api/onboarding/info/{token}")
def info_pase_onboarding(token: str):
    """Devuelve contexto del operativo y sectores cuando el brigadista escanea el QR."""
    info_tok = _validar_token_enrolamiento(token)
    if not info_tok:
        raise HTTPException(status_code=404, detail="El código QR de enrolamiento expiró o no es válido.")

    recursos = _leer_recursos_db()
    conn = get_connection()
    c = conn.cursor()
    ev_id = info_tok.get("evento_id") or obtener_evento_activo_id(c)
    c.execute("SELECT * FROM eventos WHERE id = ?;", (ev_id,))
    ev = c.fetchone()
    conn.close()

    return {
        "valido": True,
        "token": token.strip().upper(),
        "evento": dict(ev) if ev else None,
        "sectores": recursos["sectores"],
        "personal": recursos["personal"]
    }


@app.post("/api/onboarding/registrar")
def auto_registrar_brigadista_qr(payload: RegistrarBrigadistaQrPayload, request: Request):
    """
    Auto-registro Plug & Play de Brigadista tras escanear el QR en móvil / Ionic APK:
    crea o actualiza su ficha en SQLite, activa presencia en vivo en Redis, audita en SHA-256
    y emite notificación push SSE instantánea al Puesto de Mando.
    """
    ip_cli = request.client.host if request.client else "movil"
    tok = (payload.token or "").strip().upper()
    if tok:
        info_tok = _validar_token_enrolamiento(tok)
        if not info_tok:
            raise HTTPException(status_code=401, detail="Pase QR inválido o expirado. Solicita un nuevo QR al Mando.")

    nombre_limpio = payload.nombre.strip()
    if len(nombre_limpio) < 3:
        raise HTTPException(status_code=400, detail="Ingresa tu nombre y apellido completos.")

    rol_seguro = payload.rol if payload.rol in ("PARAMEDICO_CAMPO", "PARAMEDICO_ACV", "PARAMEDICO_AMBULANCIA") else "PARAMEDICO_CAMPO"

    conn = get_connection()
    c = conn.cursor()
    ev_id = obtener_evento_activo_id(c)

    if payload.personal_id:
        c.execute("SELECT * FROM personal WHERE id = ?;", (payload.personal_id,))
        existente = c.fetchone()
    else:
        c.execute("SELECT * FROM personal WHERE lower(nombre) = ?;", (nombre_limpio.lower(),))
        existente = c.fetchone()

    if existente:
        p_id = existente["id"]
        usuario_asignado = existente["usuario"]
        c.execute("""
            UPDATE personal SET
                rol = ?, sector_actual_id = ?, sector_nombre = ?,
                telefono = ?, estado = 'DISPONIBLE', activo = 1
            WHERE id = ?;
        """, (
            rol_seguro,
            payload.sector_id or existente["sector_actual_id"],
            payload.sector_nombre or existente["sector_nombre"],
            payload.telefono or existente["telefono"],
            p_id
        ))
    else:
        p_id = f"param-qr-{uuid.uuid4().hex[:6]}"
        base_usr = re.sub(r"[^a-z0-9]+", ".", nombre_limpio.lower()).strip(".")[:18] or "brigadista"
        usuario_asignado = f"{base_usr}.{uuid.uuid4().hex[:3]}"
        clave_inicial = (payload.cedula or "").strip()[-4:] or "2026"
        pwd_hash = hash_password(f"sepam{clave_inicial}*")
        c.execute("""
            INSERT INTO personal (
                id, nombre, usuario, password_temporal, password_hash, rol,
                sector_actual_id, sector_nombre, estado, atencion_actual_id, telefono, activo
            ) VALUES (?, ?, ?, '••••••••', ?, ?, ?, ?, 'DISPONIBLE', NULL, ?, 1);
        """, (
            p_id, nombre_limpio, usuario_asignado, pwd_hash, rol_seguro,
            payload.sector_id or "sec-a", payload.sector_nombre or "ZONA A - GRADAS",
            payload.telefono or "0990000000"
        ))

    if tok:
        c.execute("UPDATE tokens_enrolamiento SET usos = usos + 1 WHERE token = ?;", (tok,))

    conn.commit()
    c.execute("SELECT * FROM personal WHERE id = ?;", (p_id,))
    fila = c.fetchone()
    conn.close()

    brigadista_obj = {
        "id": fila["id"],
        "nombre": fila["nombre"],
        "usuario": fila["usuario"],
        "passwordTemporal": "••••••••",
        "rol": fila["rol"],
        "sectorActualId": fila["sector_actual_id"],
        "sectorNombre": fila["sector_nombre"],
        "estado": fila["estado"],
        "telefono": fila["telefono"],
        "activo": True
    }

    redis_service.registrar_heartbeat_brigadista(fila["id"], {
        "nombre": fila["nombre"],
        "rol": fila["rol"],
        "sector_id": fila["sector_actual_id"],
        "sector_nombre": fila["sector_nombre"],
        "estado": "DISPONIBLE",
        "modo": payload.dispositivo or "QR_MOVIL"
    })

    registrar_auditoria(
        usuario=fila["usuario"],
        nombre_usuario=fila["nombre"],
        rol=fila["rol"],
        modulo="ONBOARDING",
        severidad="INFO",
        accion="ENROLAMIENTO_QR_BRIGADISTA",
        detalles=f"Brigadista '{fila['nombre']}' enlazado en {fila['sector_nombre']} ({fila['rol']})" + (f" con pase {tok}" if tok else ""),
        dispositivo=payload.dispositivo or "App Móvil Ionic",
        ip_origen=ip_cli,
        evento_id=ev_id
    )

    token_sesion = crear_token_sesion(sub=fila["usuario"], rol=fila["rol"], nombre=fila["nombre"])
    realtime_hub.broadcast("recursos_actualizados", {"tipo": "personal", "brigadista": brigadista_obj})
    realtime_hub.broadcast("brigadista_enrolado", brigadista_obj)

    return {
        "mensaje": f"¡Bienvenido {fila['nombre']}! Enlazado a {fila['sector_nombre']}",
        "token": token_sesion,
        "brigadista": brigadista_obj
    }


@app.post("/api/presencia/heartbeat")
def latido_presencia_brigadista(item: HeartbeatBrigadistaPayload):
    redis_service.registrar_heartbeat_brigadista(item.brigadista_id, {
        "nombre": item.nombre,
        "rol": item.rol,
        "sector_id": item.sector_id,
        "sector_nombre": item.sector_nombre,
        "estado": item.estado,
        "modo": item.modo
    })
    return {"ok": True, "activos": len(redis_service.listar_brigadistas_en_linea())}


@app.get("/api/presencia/activos")
def obtener_brigadistas_activos():
    lista = redis_service.listar_brigadistas_en_linea()
    return {"total_online": len(lista), "brigadistas": lista}


# ==================== CENTRO CORPORATIVO DE AUDITORÍA E INTEGRIDAD SHA-256 ====================

@app.get("/api/logs")
def listar_logs(
    limite: int = 250,
    modulo: Optional[str] = None,
    severidad: Optional[str] = None,
    busqueda: Optional[str] = None
):
    conn = get_connection()
    c = conn.cursor()
    condiciones = []
    params: List[Any] = []

    if modulo and modulo.upper() != "TODOS":
        condiciones.append("upper(COALESCE(modulo, 'SISTEMA')) = ?")
        params.append(modulo.upper())
    if severidad and severidad.upper() != "TODAS":
        condiciones.append("upper(COALESCE(severidad, 'INFO')) = ?")
        params.append(severidad.upper())
    if busqueda and busqueda.strip():
        patron = f"%{busqueda.strip().lower()}%"
        condiciones.append("(lower(nombre_usuario) LIKE ? OR lower(usuario) LIKE ? OR lower(accion) LIKE ? OR lower(detalles) LIKE ?)")
        params.extend([patron, patron, patron, patron])

    where_sql = f"WHERE {' AND '.join(condiciones)}" if condiciones else ""
    params.append(max(1, min(1000, limite)))
    c.execute(f"SELECT * FROM logs_auditoria {where_sql} ORDER BY rowid DESC LIMIT ?;", params)
    rows = [dict(r) for r in c.fetchall()]
    conn.close()
    return rows


@app.get("/api/logs/integridad")
def auditar_integridad_cadena():
    return verificar_integridad_auditoria()


@app.post("/api/logs")
def registrar_log(item: LogCreate, request: Request):
    ip_cli = request.client.host if request.client else "web"
    info = registrar_auditoria(
        usuario=item.usuario,
        nombre_usuario=item.nombre_usuario,
        rol=item.rol,
        accion=item.accion,
        detalles=item.detalles,
        modulo="OPERATIVO",
        severidad="INFO",
        dispositivo=item.dispositivo or "Web",
        ip_origen=ip_cli
    )
    return {"mensaje": "Log registrado con firma SHA-256", "id": info["id"], "hash": info["hash_integridad"]}


# ==================== ANALÍTICA DUCKDB 1.5 Y REPORTES EJECUTIVOS ====================

@app.get("/api/analitica/resumen")
def analitica_resumen(evento_id: Optional[str] = None):
    if not evento_id:
        cached = redis_service.get_cache_metricas("resumen_metricas")
        if cached:
            cached["fuente"] = "REDIS_CACHE"
            return cached

    try:
        resultado = analytics.obtener_resumen_operativo(evento_id=evento_id)
        resultado["fuente"] = "DUCKDB_COMPUTED"
        if not evento_id:
            redis_service.set_cache_metricas(resultado, ttl_segundos=5, sufijo="resumen_metricas")
        return resultado
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error en motor DuckDB: {str(e)}")


@app.get("/api/analitica/ejecutiva")
def analitica_ejecutiva(evento_id: Optional[str] = None):
    if not evento_id:
        cached = redis_service.get_cache_metricas("ejecutiva")
        if cached:
            cached["fuente"] = "REDIS_CACHE"
            return cached
    try:
        resultado = analytics.obtener_analitica_ejecutiva(evento_id=evento_id)
        resultado["brigadistas_en_linea"] = redis_service.listar_brigadistas_en_linea()
        resultado["fuente"] = "DUCKDB_OLAP_1.5"
        if not evento_id:
            redis_service.set_cache_metricas(resultado, ttl_segundos=5, sufijo="ejecutiva")
        return resultado
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error en motor ejecutivo DuckDB: {str(e)}")


@app.get("/api/analitica/curva-horaria")
def analitica_curva(evento_id: Optional[str] = None):
    return analytics.obtener_resumen_operativo(evento_id=evento_id).get("curva_horaria", [])


@app.get("/api/analitica/sectores-calor")
def analitica_sectores(evento_id: Optional[str] = None):
    return analytics.obtener_resumen_operativo(evento_id=evento_id).get("sectores", [])


@app.get("/api/analitica/triage-distribucion")
def analitica_triage(evento_id: Optional[str] = None):
    return analytics.obtener_resumen_operativo(evento_id=evento_id).get("triage", {})


@app.get("/api/reportes/excel")
@app.get("/api/analitica/exportar-excel")
def descargar_reporte_excel(evento_id: Optional[str] = None):
    conn = get_connection()
    c = conn.cursor()
    ev_id = evento_id or obtener_evento_activo_id(c)
    ev_row = c.execute("SELECT nombre FROM eventos WHERE id = ? LIMIT 1;", (ev_id,)).fetchone()
    conn.close()
    ev_slug = slug_seguro(ev_row[0] if ev_row else "SEPAM")
    nombre_descarga = f"Reporte_Oficial_SEPAM_{ev_slug}.xlsx"

    temp_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "exports")
    os.makedirs(temp_dir, exist_ok=True)
    archivo = os.path.join(temp_dir, nombre_descarga)
    analytics.generar_reporte_excel(archivo, evento_id=ev_id)
    registrar_auditoria(
        usuario="pmu.reportes",
        nombre_usuario="Puesto de Mando",
        rol="SUPER_ADMIN",
        modulo="REPORTES",
        severidad="INFO",
        accion="DESCARGA_EXCEL_OFICIAL",
        detalles=f"Exportación libro multi-hoja DuckDB ({nombre_descarga})",
        evento_id=ev_id
    )
    return FileResponse(
        path=archivo,
        filename=nombre_descarga,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )


@app.get("/api/reportes/auditoria-excel")
def descargar_auditoria_excel(_: str = Depends(exigir_clave_pmu)):
    nombre_descarga = f"Bitacora_Auditoria_SEPAM_{datetime.now().strftime('%Y%m%d_%H%M')}.xlsx"
    temp_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "exports")
    os.makedirs(temp_dir, exist_ok=True)
    archivo = os.path.join(temp_dir, nombre_descarga)
    analytics.generar_reporte_auditoria_excel(archivo)
    return FileResponse(
        path=archivo,
        filename=nombre_descarga,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )


@app.get("/api/reportes/csv")
def descargar_reporte_csv(evento_id: Optional[str] = None):
    conn = get_connection()
    c = conn.cursor()
    ev_id = evento_id or obtener_evento_activo_id(c)
    ev_row = c.execute("SELECT nombre FROM eventos WHERE id = ? LIMIT 1;", (ev_id,)).fetchone()
    conn.close()
    ev_slug = slug_seguro(ev_row[0] if ev_row else "SEPAM")
    nombre_descarga = f"Atenciones_Triage_SEPAM_{ev_slug}.csv"

    temp_dir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "exports")
    os.makedirs(temp_dir, exist_ok=True)
    archivo = os.path.join(temp_dir, nombre_descarga)
    analytics.generar_reporte_csv(archivo, evento_id=ev_id)
    return FileResponse(
        path=archivo,
        filename=nombre_descarga,
        media_type="text/csv"
    )


# ==================== DISTRIBUCIÓN DIRECTA DE APK ANDROID (IONIC + CAPACITOR) ====================

def _buscar_ruta_apk() -> Optional[str]:
    base_backend = os.path.dirname(os.path.abspath(__file__))
    raiz_repo = os.path.dirname(base_backend)
    candidatos = [
        os.path.join(base_backend, "releases", "SEPAM-Brigadistas.apk"),
        os.path.join(raiz_repo, "releases", "SEPAM-Brigadistas.apk"),
        os.path.join(raiz_repo, "public", "SEPAM-Brigadistas.apk"),
        os.path.join(raiz_repo, "android", "app", "build", "outputs", "apk", "debug", "app-debug.apk")
    ]
    for ruta in candidatos:
        if os.path.exists(ruta):
            return ruta
    return None


@app.get("/api/apk/info")
def info_apk_android():
    ruta = _buscar_ruta_apk()
    if not ruta:
        return {"disponible": False, "nombre": "SEPAM-Brigadistas.apk"}
    tam_mb = round(os.path.getsize(ruta) / (1024 * 1024), 2)
    return {
        "disponible": True,
        "nombre": "SEPAM-Brigadistas.apk",
        "tamano_mb": tam_mb,
        "framework": "Ionic 9 + Angular 21 + Capacitor 9",
        "url_descarga": "/api/apk/descargar"
    }


@app.get("/api/apk/descargar")
def descargar_apk_android():
    ruta = _buscar_ruta_apk()
    if not ruta:
        raise HTTPException(status_code=404, detail="APK aún no compilado en este servidor.")
    return FileResponse(
        path=ruta,
        filename="SEPAM-Brigadistas.apk",
        media_type="application/vnd.android.package-archive"
    )


# ==================== RESPALDOS DE BD ====================

@app.get("/api/db/descargar")
def descargar_db_sqlite(_: str = Depends(exigir_clave_pmu)):
    db_path = get_db_path()
    if not os.path.exists(db_path):
        raise HTTPException(status_code=404, detail="Base de datos sepam.db no encontrada")
    return FileResponse(path=db_path, filename="sepam.db", media_type="application/x-sqlite3")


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
    return FileResponse(path=json_path, filename="redis_sepam_backup.json", media_type="application/json")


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
    print("Iniciando SEPAM Backend v4.0: Multi-Evento + SSE + SQLite WAL + DuckDB 1.5 + Redis 7 en puerto 8000...")
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=False)
