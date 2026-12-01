import os
import sys
import json
import pytest
from fastapi.testclient import TestClient

# Asegurar resolución del paquete backend
BACKEND_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if BACKEND_DIR not in sys.path:
    sys.path.insert(0, BACKEND_DIR)


@pytest.fixture()
def client(tmp_path, monkeypatch):
    """Crea una base SQLite WAL aislada por test para garantizar repetibilidad determinista (Pressman SQA)."""
    db_file = tmp_path / "test_sepam.db"
    monkeypatch.setenv("SEPAM_DB_PATH", str(db_file))
    monkeypatch.setenv("SEPAM_PBKDF2_ITERATIONS", "10000")
    monkeypatch.setenv("SEPAM_DISABLE_REDIS", "1")
    monkeypatch.setenv("SEPAM_DIRECTOR_PIN", "2026")
    monkeypatch.setenv("SEPAM_MASTER_KEY", "SEPAM-TEST-MASTER-KEY")
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "")

    import database
    import main

    database.init_db()
    with TestClient(main.app) as c:
        yield c


def test_estado_salud_y_arquitectura(client: TestClient):
    res = client.get("/api/estado")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ONLINE"
    assert body["version"] == "5.0.0"
    assert "SQLite 3" in body["motores"]["oltp"]


def test_criptografia_pbkdf2_y_login_individual(client: TestClient):
    from security import hash_password, verify_password, crear_token_sesion, verificar_token_sesion

    hashed = hash_password("claveSecreta2026!")
    assert hashed.startswith("pbkdf2_sha256$")
    assert verify_password("claveSecreta2026!", hashed) is True
    assert verify_password("incorrecta", hashed) is False

    tok = crear_token_sesion("pedro.zavala", "JEFE_OPERACIONES", "Pedro Zavala")
    claims = verificar_token_sesion(tok)
    assert claims is not None
    assert claims["sub"] == "pedro.zavala"
    # Alterar firma debe invalidar el token inmediatamente
    assert verificar_token_sesion(tok + "a") is None

    # Login real contra base de datos con PBKDF2
    ok_login = client.post("/api/auth/login", json={"usuario": "pedro.zavala", "password": "zavala2026*"})
    assert ok_login.status_code == 200
    assert ok_login.json()["autenticado"] is True
    assert ok_login.json()["token"]

    bad_login = client.post("/api/auth/login", json={"usuario": "pedro.zavala", "password": "mal"})
    assert bad_login.status_code == 401


def test_endpoints_administrativos_bloquean_acceso_no_autorizado(client: TestClient):
    # Sin cabecera X-SEPAM-Key ni Bearer debe devolver 401 Unauthorized
    r_unauth = client.post("/api/sectores", json={"codigo": "ZONA X", "nombre": "ZONA X", "capacidadPersonal": 4})
    assert r_unauth.status_code == 401

    # Desbloqueo mediante PIN de Dirección devuelve clave y token firmados
    r_pin = client.post("/api/auth/verificar-pin", json={"pin": "2026"})
    assert r_pin.status_code == 200
    clave = r_pin.json()["clave"]

    r_auth = client.post(
        "/api/sectores",
        json={"codigo": "ZONA VIP", "nombre": "ZONA VIP PALCOS", "capacidadPersonal": 4},
        headers={"X-SEPAM-Key": clave}
    )
    assert r_auth.status_code == 200


def test_multievento_aislamiento_e_historial(client: TestClient):
    clave = client.post("/api/auth/verificar-pin", json={"pin": "2026"}).json()["clave"]
    headers = {"X-SEPAM-Key": clave}

    ev_inicial = client.get("/api/evento").json()["id"]

    # 1. Registrar paciente en Evento 1
    client.post("/api/atenciones", json={
        "id": "AT-EVT1-01",
        "codigo": "AT-EVT1-01",
        "timestamp": "16:30:00",
        "fecha": "27/11/2026",
        "sector_id": "sec-a",
        "sector_nombre": "ZONA A - GRADAS",
        "paramedico_id": "param-1",
        "paramedico_nombre": "Zuleyka Lara",
        "triage_color": "ROJO",
        "paciente_nombre": "Paciente Concierto Uno",
        "paciente_edad": 29,
        "motivo": "Trauma o caída",
        "derivacion": "AMBULANCIA"
    })
    assert len(client.get("/api/atenciones").json()) == 1

    # 2. Crear Evento 2 activándolo (archiva Evento 1 sin borrar sus pacientes)
    r_nuevo = client.post("/api/eventos", json={
        "nombre": "PARTIDO FINAL LIGA",
        "ciudad": "QUITO",
        "lugar": "Estadio Rodrigo Paz",
        "fecha": "28/11/2026",
        "horario": "18:00 - 22:00",
        "riesgo": "Alto",
        "aforo_estimado": 40000,
        "activar": True
    }, headers=headers)
    assert r_nuevo.status_code == 200
    ev2_id = r_nuevo.json()["evento"]["id"]

    # En Evento 2 la lista activa empieza limpia (0 pacientes)
    assert len(client.get("/api/atenciones").json()) == 0

    # El historial conserva ambos eventos y el conteo exacto del Evento 1
    historial = client.get("/api/eventos").json()
    assert len(historial) == 2
    ev1_hist = next(e for e in historial if e["id"] == ev_inicial)
    assert ev1_hist["estado"] == "CERRADO"
    assert ev1_hist["total_atenciones"] == 1
    assert ev1_hist["total_rojos"] == 1

    # 3. Reactivar Evento 1 restaura inmediatamente sus pacientes
    client.post(f"/api/eventos/{ev_inicial}/activar", headers=headers)
    atenciones_ev1 = client.get("/api/atenciones").json()
    assert len(atenciones_ev1) == 1
    assert atenciones_ev1[0]["id"] == "AT-EVT1-01"
    assert ev2_id != ev_inicial


def test_merge_concurrente_detalles_json_sin_perdida_de_datos(client: TestClient):
    # Paso 1: Brigadista registra atención con cédula y medicación in situ
    r1 = client.post("/api/atenciones", json={
        "id": "AT-MERGE-01",
        "codigo": "AT-MERGE-01",
        "timestamp": "17:00:00",
        "fecha": "27/11/2026",
        "triage_color": "AMARILLO",
        "paciente_nombre": "María Andrade",
        "detalles": {
            "cedula": "1710034065",
            "medicamentosInSitu": "Paracetamol 1g + Vendaje"
        }
    })
    assert r1.status_code == 200
    assert r1.json()["version"] == 1

    # Paso 2: Médico ACV envía signos vitales sin reenviar medicamentosInSitu ni cedula
    r2 = client.post("/api/atenciones", json={
        "id": "AT-MERGE-01",
        "codigo": "AT-MERGE-01",
        "timestamp": "17:10:00",
        "fecha": "27/11/2026",
        "triage_color": "ROJO",
        "paciente_nombre": "No identificado",
        "detalles": {
            "estado": "EN_CONSULTA",
            "signosVitales": {"fc": 118, "spo2": 90, "glasgow": 14}
        }
    })
    assert r2.status_code == 200
    assert r2.json()["version"] == 2

    guardada = client.get("/api/atenciones").json()[0]
    assert guardada["paciente_nombre"] == "María Andrade"
    assert guardada["detalles"]["cedula"] == "1710034065"
    assert guardada["detalles"]["medicamentosInSitu"] == "Paracetamol 1g + Vendaje"
    assert guardada["detalles"]["signosVitales"]["spo2"] == 90


def test_analitica_duckdb_normalizacion_24h_y_exportacion_excel(client: TestClient):
    client.post("/api/atenciones", json={
        "id": "AT-H1",
        "codigo": "AT-H1",
        "timestamp": "06:25 p. m.",
        "fecha": "27/11/2026",
        "sector_nombre": "ZONA C - ESCENARIO",
        "triage_color": "ROJO",
        "paciente_edad": 30,
        "derivacion": "AMBULANCIA"
    })
    client.post("/api/atenciones", json={
        "id": "AT-H2",
        "codigo": "AT-H2",
        "timestamp": "16:15:00",
        "fecha": "27/11/2026",
        "sector_nombre": "ZONA A - GRADAS",
        "triage_color": "VERDE",
        "paciente_edad": 20,
        "derivacion": "ALTA"
    })

    resumen = client.get("/api/analitica/resumen").json()
    assert resumen["triage"]["total_atenciones"] == 2
    assert resumen["triage"]["rojos"] == 1
    assert resumen["triage"]["edad_promedio"] == 25.0
    horas = [b["hora"] for b in resumen["curva_horaria"]]
    assert "16:00" in horas
    assert "18:00" in horas  # '06:25 p. m.' convertido correctamente a '18:00'

    excel_resp = client.get("/api/reportes/excel")
    assert excel_resp.status_code == 200
    assert "spreadsheetml" in excel_resp.headers["content-type"]
    assert len(excel_resp.content) > 1000

    ejecutiva = client.get("/api/analitica/ejecutiva").json()
    assert ejecutiva["embudo"]["total_ingresos"] == 2
    assert ejecutiva["embudo"]["traslados_hospital_msp002"] == 1
    assert len(ejecutiva["pareto_motivos"]) >= 1


def test_flujo_comercial_plug_and_play_qr_limpieza_y_auditoria_sha256(client: TestClient):
    clave = client.post("/api/auth/verificar-pin", json={"pin": "2026"}).json()["clave"]
    headers = {"X-SEPAM-Key": clave}

    # 1. Admin genera Pase QR de Enrolamiento Plug & Play
    r_qr = client.post("/api/onboarding/generar-qr", json={"duracion_horas": 12}, headers=headers)
    assert r_qr.status_code == 200
    token_qr = r_qr.json()["token"]
    assert token_qr.startswith("OP-")

    # 2. Móvil consulta el pase QR y auto-registra un nuevo brigadista de la empresa
    r_info = client.get(f"/api/onboarding/info/{token_qr}")
    assert r_info.status_code == 200
    assert r_info.json()["valido"] is True

    r_reg = client.post("/api/onboarding/registrar", json={
        "token": token_qr,
        "nombre": "Lcdo. Roberto Alarcón",
        "cedula": "1710034065",
        "telefono": "0998887766",
        "rol": "PARAMEDICO_CAMPO",
        "sector_id": "sec-c",
        "sector_nombre": "ZONA C - ESCENARIO Y FOSO",
        "dispositivo": "Ionic Android APK"
    })
    assert r_reg.status_code == 200
    assert r_reg.json()["brigadista"]["nombre"] == "Lcdo. Roberto Alarcón"

    # 3. Verificar presencia activa en Redis/RAM
    activos = client.get("/api/presencia/activos").json()
    assert activos["total_online"] >= 1
    assert any(b["nombre"] == "Lcdo. Roberto Alarcón" for b in activos["brigadistas"])

    # 4. Registrar atención y luego limpiar Dashboard completo
    client.post("/api/atenciones", json={
        "id": "AT-CLEAN-01",
        "codigo": "AT-CLEAN-01",
        "timestamp": "18:30:00",
        "fecha": "01/12/2026",
        "triage_color": "ROJO",
        "paciente_nombre": "Paciente Prueba Limpieza"
    })
    assert len(client.get("/api/atenciones").json()) == 1

    r_clean = client.post("/api/operativo/limpiar", json={"archivar_antes": False, "motivo": "Fin de simulacro"}, headers=headers)
    assert r_clean.status_code == 200
    assert len(client.get("/api/atenciones").json()) == 0

    # 5. Verificar cadena criptográfica de auditoría SHA-256
    integridad = client.get("/api/logs/integridad").json()
    assert integridad["integra"] is True
    assert integridad["registros_encadenados"] >= 4
