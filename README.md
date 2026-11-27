# SEPAM v4.0 — Sistema de Mando Operativo y Triaje Prehospitalario

> Plataforma integral de grado clínico-operativo para gestión de emergencias médicas, triaje táctico START y mando central en tiempo real en eventos de concentración masiva (estadios, conciertos, ferias y operativos interinstitucionales).

- **Frontend Producción (Vercel Edge + PWA):** [https://sepam-mando-operativo.vercel.app](https://sepam-mando-operativo.vercel.app)
- **Terminal Móvil PWA / Campo:** [https://sepam-mando-operativo.vercel.app/movil?modo=apk](https://sepam-mando-operativo.vercel.app/movil?modo=apk)
- **Backend API Segura (Oracle Cloud + TLS Let's Encrypt):** [https://sepam.150-136-238-32.sslip.io/sepam-api/estado](https://sepam.150-136-238-32.sslip.io/sepam-api/estado)
- **Documentación Formal de Ingeniería (IEEE 29148 / Roger S. Pressman):** [`docs/INGENIERIA_SOFTWARE_PRESSMAN.md`](docs/INGENIERIA_SOFTWARE_PRESSMAN.md)

---

## Novedades clave en SEPAM v4.0 (Edición 10/10)

- **Árbol Clínico Interactivo START:** Asistente paso a paso (Marcha → Respiración/Vía Aérea → FR > 30 / Perfusión → Estado Mental) que calcula automáticamente la prioridad (`ROJO`, `AMARILLO`, `VERDE`, `NEGRO`) y audita el criterio clínico aplicado, manteniendo disponible el modo directo para paramédicos expertos.
- **Formulario Oficial MSP-002 Completo:** Desglose neurológico **Glasgow (`O + V + M = 3..15`)**, evaluación pupilar (`Isocóricas reactivas`, `Anisocóricas`, `Midriáticas`, `Mióticas`), alergias/antecedentes **AMPLE**, **firma digital táctil (`<canvas>` Base64)** del responsable médico y vista oficial lista para impresión legal.
- **Tiempo Real Push (`SSE` < 20 ms):** Canal persistente `GET /api/stream` (Server-Sent Events) con reconexión exponencial automática y cabeceras `X-Accel-Buffering: no`, eliminando la latencia de sondeo entre brigadistas, ACV y Puesto de Mando Unificado (PMU).
- **Arquitectura Multi-Evento e Historial Completo:** Creación y archivo de múltiples operativos (`ACTIVO` / `CERRADO`) sin pérdida de expedientes previos, con selector histórico y exportación aislada por evento.
- **Control de Concurrencia sin Pérdida de Datos:** Merge profundo JSON sin nulos (`_merge_profundo_sin_nulos`) y versionado optimista (`version`) en `POST /api/atenciones` cuando brigadista, médico ACV y ambulancia actualizan simultáneamente al mismo paciente.
- **Seguridad Criptográfica E2E:** Contraseñas con `PBKDF2-HMAC-SHA256` (260,000 iteraciones + salt aleatorio de 128 bits), tokens de sesión firmados `HMAC-SHA256` (`Authorization: Bearer`), bloqueo de endpoints administrativos y transporte cifrado **HTTPS TLS 1.3** de extremo a extremo entre Vercel y Oracle Cloud.
- **Modo LEGO Seguro en PMU:** Interruptor explícito `🔒 Diseño Seguro` / `🔓 Edición Activa` que evita arrastrar o eliminar widgets accidentalmente durante una emergencia real.
- **Calidad SQA Automatizada (Pressman):** Suite unitaria frontend con **Vitest**, pruebas integrales de API/criptografía/concurrencia con **Pytest** y pipeline **GitHub Actions CI** (`.github/workflows/ci.yml`).

---

## Arquitectura

```text
Brigadistas (PWA / APK 4G)             Puesto de Mando Unificado (Web PMU)
            |                                           |
            v                                           v
+-------------------------------------------------------------------+
|               Frontend Angular 21 (Signals + Router + PWA)        |
|               Vercel Edge Network — HTTPS TLS                     |
+-------------------------------------------------------------------+
                                |
          /api/* proxy TLS 1.3 (sepam.150-136-238-32.sslip.io)
          + Canal Push en Vivo SSE (/api/stream)
                                |
                                v
+-------------------------------------------------------------------+
|               FastAPI v4.0 Backend (Python 3.12 + Nginx TLS)      |
|               Oracle Cloud / Laptop Hotspot PMU (:8000)           |
+--------------------+----------------------+-----------------------+
                     |                      |                       |
              SQLite 3 (WAL)          DuckDB 1.5 (OLAP)      Redis 7 + SSE Hub
           OLTP + Multi-evento      Analítica + Excel .xlsx   Push tiempo real
```

---

## Credenciales de acceso

| Rol | Usuario | Método de Acceso | Permisos |
|-----|---------|------------------|----------|
| **Super Usuario (PMU)** | `pedro.zavala` / `admin1` / `sebastian.zavala` | Login individual (`PBKDF2`), Clave 2h Telegram (`@SEPAMando_Bot`) o PIN Dirección | Dashboard PMU, archivo multi-evento, reportes Excel DuckDB, CRUD de flota/personal, QR y LEGO Builder |
| **Brigadista / Médico ACV** | Cualquier personal activo o modo rápido | Login individual o botón **"Entrar Modo Campo"** (`/movil?modo=apk`) | Terminal móvil 1 pulgar, asistente clínico START, cola offline-first, ACV y formulario MSP-002 con firma |

---

## Estructura del repositorio

```text
sepam-mando-operativo/
├── docs/
│   └── INGENIERIA_SOFTWARE_PRESSMAN.md  # SRS IEEE 29148, Máquina de Estados, RMMM y Matriz RTM
├── .github/workflows/
│   └── ci.yml                           # Pipeline CI/CD (Build + Vitest + Pytest)
├── src/app/
│   ├── components/
│   │   ├── dashboard/                   # Dashboard PMU con bloqueo seguro LEGO y selector de eventos
│   │   ├── paramedic-mobile/            # Terminal móvil PWA con asistente clínico START
│   │   ├── medical-acv/                 # Estabilización ACV con semáforos clínicos y START
│   │   ├── ambulance/                   # Formulario MSP-002 (Glasgow O/V/M, pupilas, AMPLE y firma táctil)
│   │   ├── admin-panel/                 # Gestión multi-evento, recursos, personal y auditoría
│   │   └── ...
│   ├── services/
│   │   ├── ui-state.service.ts          # Bus reactivo tipado con Signals (0 CustomEvents globales)
│   │   ├── offline-queue.service.ts     # Cola transaccional Offline-First desacoplada
│   │   ├── realtime-stream.service.ts   # Cliente SSE con backoff exponencial
│   │   ├── emergency.service.ts         # Orquestador clínico-operativo y multievento
│   │   ├── database.service.ts          # Cliente HTTP resiliente (Cloud TLS / Hotspot / Local)
│   │   └── access-auth.service.ts       # Sesiones Bearer + RBAC
│   └── utils/
│       └── clinical.util.ts             # Funciones puras: Módulo 10, START, Glasgow y exportadores
└── backend/
    ├── main.py                          # API FastAPI v4.0 + SSE + RBAC + Merge concurrente
    ├── security.py                      # PBKDF2-HMAC-SHA256 + Tokens firmados HMAC-SHA256
    ├── realtime_hub.py                  # Broker asíncrono Server-Sent Events (SSE)
    ├── database.py                      # SQLite WAL + Migraciones automáticas + Multievento
    ├── analytics.py                     # Consultas vectorizadas DuckDB + Reportes Excel/CSV por evento
    └── tests/test_api.py                # Suite de pruebas automatizadas SQA (Pytest)
```

---

## Ejecución local y pruebas SQA

### Frontend (Angular 21 + Vitest)

```bash
npm install
npm run start                 # Servidor dev en http://localhost:4200
npm run build                 # Build producción optimizado
npx ng test --watch=false     # Suite unitaria Vitest
```

### Backend (FastAPI + Pytest)

```bash
cd backend
python -m venv venv
venv\Scripts\activate         # En Linux/macOS: source venv/bin/activate
pip install -r requirements.txt
python main.py                # API en http://localhost:8000/docs
pytest tests -v               # Suite integral SQA (Criptografía, RBAC, Multievento, Merge, DuckDB)
```

---

## Autoría

Desarrollado por **Pedro Zavala M.** — [PeterPandaDeveloper](https://github.com/PeterPandaDeveloper)
