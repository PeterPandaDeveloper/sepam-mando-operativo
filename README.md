# SEPAM v5.0 Enterprise — Sistema Plug & Play de Mando Operativo, Triaje y App Ionic

> Solución corporativa llave en mano para gestión de emergencias médicas, triaje táctico START y mando central en tiempo real: el Administrador desbloquea el Dashboard vía **Telegram**, genera un **Pase QR Plug & Play** y los brigadistas se registran y transmiten en vivo desde la **App Nativa Ionic + Capacitor (`.apk`)** o desde cualquier navegador móvil.

- **Web Puesto de Mando Unificado (PMU):** [https://sepam-mando-operativo.vercel.app](https://sepam-mando-operativo.vercel.app)
- **App Móvil / Enrolamiento QR:** [https://sepam-mando-operativo.vercel.app/movil?modo=apk](https://sepam-mando-operativo.vercel.app/movil?modo=apk)
- **Descarga Directa APK Android Oficial:** `/api/apk/descargar` (`SEPAM-Brigadistas.apk`)
- **Documentación de Ingeniería (IEEE 29148 / Pressman):** [`docs/INGENIERIA_SOFTWARE_PRESSMAN.md`](docs/INGENIERIA_SOFTWARE_PRESSMAN.md)

---

## Flujo Comercial Plug & Play en 3 Pasos

1. **Administrador entra vía Telegram:** Solicita su clave temporal de 2 horas en `@SEPAMando_Bot` (o usa su Clave Maestra / PIN de Contingencia) para abrir el Dashboard en la paleta clásica institucional **Clínico Beige & Verde Bosque SEPAM (`#07483b` / `#f5f4ed`)**.
2. **Genera el Pase QR del Operativo:** Desde el botón **QR Móvil**, el sistema emite un token en vivo en **Redis** (`OP-XXXXXX`) y muestra el código QR oficial junto al botón de descarga de **`SEPAM-Brigadistas.apk`**.
3. **Brigadistas escanean y se auto-registran:** Desde la App **Ionic + Angular** en Android o la cámara del celular, cada brigadista ingresa su nombre, cédula, rol y zona asignada en 10 segundos. Inmediatamente aparece conectado en vivo en el Dashboard (`Redis Presence`), auditado con firma `SHA-256` y listo para reportar pacientes.

---

## Motores Empresariales Expandidos (v5.0)

- **App Móvil Nativa Ionic 9 + Angular 21 + Capacitor 9:** Proyecto Android nativo (`android/`), `ionic.config.json`, compilador 1-clic [`COMPILAR_APK_IONIC.bat`](COMPILAR_APK_IONIC.bat) y conexión automática Nube HTTPS ↔ Hotspot Local (`192.168.137.1`).
- **Redis 7 Enterprise:**
  - **Presencia en Vivo (`sepam:presencia:*`):** Latidos cada 25 s con TTL de 90 s para saber qué brigadistas están transmitiendo ahora mismo y en qué zona.
  - **Pases QR de Turno (`sepam:onboarding:*`):** Códigos temporales de auto-enrolamiento.
  - **Escudo Anti-Fuerza Bruta (`sepam:ratelimit:*`):** Bloqueo automático ante intentos fallidos repetidos de clave/PIN.
  - **Pub/Sub de Alertas `<1 ms` + Caché Analítico** con *fallback* automático en RAM para modo Hotspot offline.
- **DuckDB 1.5 OLAP Ejecutivo:**
  - **Embudo Clínico Completo:** Ingresos → Altas In Situ → Estabilización ACV → Traslados MSP-002 e Índice de Severidad (`%`).
  - **Análisis de Pareto de Patologías** (frecuencia acumulada SQL con funciones de ventana) y **Ranking de Productividad por Brigadista**.
  - **Libro Corporativo `.xlsx` de 5 Hojas:** Resumen Triage, Pareto Patologías, Productividad Personal, Pacientes MSP-002 y Auditoría Corporativa.
- **Limpieza Integral del Dashboard (`POST /api/operativo/limpiar`):** Botón directo **Limpiar Dashboard** con opción de descarga automática de respaldo Excel y archivado histórico antes de reiniciar contadores a cero y liberar unidades a `DISPONIBLE`.
- **Centro Corporativo de Auditoría Inmutable (`SHA-256 Chained Ledger`):** Cada login, clave, auto-registro QR, atención, limpieza y exportación queda encadenado criptográficamente con verificación en vivo (`/api/logs/integridad`) y exportación dedicada `.xlsx` / `.csv`.

---

## Compilar el APK Android (Ionic + Capacitor)

```bat
:: Doble clic o desde terminal en Windows:
COMPILAR_APK_IONIC.bat

:: O paso a paso:
npm run build
npx cap sync android
cd android && gradlew.bat assembleDebug
:: Salida copiada a: releases\SEPAM-Brigadistas.apk
```

---

## Pruebas Automatizadas SQA

```bash
# Frontend (Vitest)
npx ng test --watch=false

# Backend (Pytest)
.\backend\venv\Scripts\pytest.exe backend/tests -v
```

---

## Autoría

Desarrollado por **Pedro Zavala M.** — [PeterPandaDeveloper](https://github.com/PeterPandaDeveloper)
