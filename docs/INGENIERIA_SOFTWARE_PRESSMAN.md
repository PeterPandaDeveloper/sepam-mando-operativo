# Expediente de Ingeniería de Software — SEPAM v4.0
**Marco Metodológico:** Roger S. Pressman (*Ingeniería del Software: Un Enfoque Práctico*, 8.ª/9.ª Ed.) e **ISO/IEC/IEEE 29148** (Especificación de Requisitos).

---

## 1. Especificación de Requisitos de Software (SRS)

### 1.1 Requisitos Funcionales (RF)
| ID | Requisito Funcional | Prioridad | Módulo Asociado |
| :--- | :--- | :---: | :--- |
| **RF-01** | Registro táctico de pacientes en campo con IDs anti-colisión (`AT-XX-PXX-XXX`) y ubicación rápida en `<15 s`. | Alta | `ParamedicMobileComponent` |
| **RF-02** | Validación aritmética Módulo 10 en tiempo real para cédulas de identidad ecuatorianas. | Alta | `clinical.util.ts` |
| **RF-03** | Cálculo asistido del protocolo internacional **Triage START** (deambulación, ventilación, perfusión y estado mental). | Alta | `clinical.util.ts`, Móvil y ACV |
| **RF-04** | Encolamiento transaccional **Offline-First** con deduplicación por ficha y sincronización automática al recuperar red. | Alta | `OfflineQueueService` |
| **RF-05** | Gestión clínica en Puestos Médicos Avanzados (ACV) con ordenamiento por gravedad y alertas semafóricas de signos vitales. | Alta | `MedicalAcvComponent` |
| **RF-06** | Anexo prehospitalario **MSP-002** con desglose neurológico de Glasgow (`O+V+M`), estado pupilar, AMPLE y firma digital en lienzo `<canvas>`. | Alta | `AmbulanceComponent` |
| **RF-07** | Gestión **Multievento con historial aislado**, permitiendo archivar operativos pasados y consultar/exportar cada uno sin pérdida de datos. | Alta | `main.py` (`/api/eventos`), `AdminPanelComponent` |
| **RF-08** | Difusión instantánea de eventos y alertas críticas mediante **Server-Sent Events (SSE)** y Redis Pub/Sub (`<50 ms`). | Alta | `realtime_hub.py`, `RealtimeStreamService` |
| **RF-09** | Fusión granular concurrente (`deep merge` + control de `version`) sobre `detalles_json` evitando sobrescritura entre brigadista y médico. | Alta | `main.py` (`_merge_profundo_sin_nulos`) |
| **RF-10** | Analítica columnar OLAP con DuckDB (curva horaria normalizada 24h y libro Excel multi-hoja `.xlsx`) y cross-filtering SVG con candado de diseño. | Media | `analytics.py`, `DashboardComponent` |

### 1.2 Atributos de Calidad — FURPS+ (Requisitos No Funcionales)
- **Usabilidad (Reglas de Oro de Theo Mandel):** Operación con un pulgar en terreno, carga cognitiva mínima (botiquín y referencias de 1 toque) y modo de bloqueo `🔒 Diseño Seguro` en el Puesto de Mando para impedir mutaciones accidentales.
- **Confiabilidad y Tolerancia a Fallos:** Modo `PRAGMA journal_mode = WAL` en SQLite, degradación transparente si Redis cae, fallback en memoria para DuckDB y cola persistente en `localStorage` ante colapso de antenas 4G.
- **Seguridad por Diseño:** Contraseñas cifradas con `PBKDF2-HMAC-SHA256` (`260,000` iteraciones + salt aleatorio de 128 bits), tokens de sesión firmados con `HMAC-SHA256`, validación en tiempo constante (`hmac.compare_digest`), lista blanca de Telegram y transporte cifrado `HTTPS / TLS`.

---

## 2. Diseño Arquitectónico, Cohesión y Acoplamiento (Pressman Cap. 12–14)

### 2.1 Máquina de Estados del Ciclo de Vida del Paciente
```mermaid
stateDiagram-v2
    [*] --> EN_ATENCION: Brigadista inicia ficha (Campo)
    EN_ATENCION --> ALTA_IN_SITU: Estabilizado en sitio
    EN_ATENCION --> TRASLADO_AL_ACV: Evacuación a Carpa PMA
    EN_ATENCION --> TRASLADO_AMBULANCIA: Evacuación crítica directa
    TRASLADO_AL_ACV --> PENDIENTE_TRIAGE: Recepción en puerta ACV
    PENDIENTE_TRIAGE --> EN_SALA_ESPERA: Clasificación Triage START
    EN_SALA_ESPERA --> EN_CONSULTA: Pase a camilla médica
    EN_CONSULTA --> OBSERVACION: Vigilancia en camilla
    OBSERVACION --> EN_CONSULTA: Reevaluación signos
    EN_CONSULTA --> ALTA_ACV: Alta médica en carpa
    EN_CONSULTA --> TRASLADO_AMBULANCIA: Derivación hospitalaria
    TRASLADO_AMBULANCIA --> EN_AMBULANCIA: Abordaje unidad móvil
    EN_AMBULANCIA --> ALTA_AMBULANCIA: Alta ambulatoria
    EN_AMBULANCIA --> TRASLADO_HOSPITALARIO: Entrega MSP-002 + Firma Receptor
    ALTA_IN_SITU --> [*]
    ALTA_ACV --> [*]
    ALTA_AMBULANCIA --> [*]
    TRASLADO_HOSPITALARIO --> [*]
```

### 2.2 Matriz de Modularidad (Alta Cohesión / Bajo Acoplamiento)
| Módulo | Responsabilidad Única (Cohesión Funcional) | Tipo de Acoplamiento |
| :--- | :--- | :--- |
| `clinical.util.ts` | Funciones clínicas puras (Módulo 10, START $V(G)=6$, Glasgow, exportadores). | **De Datos** (cero dependencias de framework o DOM global). |
| `UiStateService` | Estado reactivo de navegación, modales y candado de edición LEGO. | **De Datos / Señales** (elimina acoplamiento común por `window.dispatchEvent`). |
| `OfflineQueueService` | Cola transaccional local, deduplicación por ID y reintento ante fallos. | **De Datos** (inyectado por interfaz limpia). |
| `RealtimeStreamService` | Suscripción SSE con reconexión exponencial y despacho tipado RxJS. | **De Mensaje** (flujo unidireccional desacoplado). |
| `backend/security.py` | Hashing `PBKDF2-HMAC-SHA256` y firma/verificación de tokens `HMAC`. | **De Datos** (módulo criptográfico autónomo). |
| `backend/realtime_hub.py` | Broker asíncrono de colas SSE para difusión en tiempo real. | **De Mensaje** (independiente de la capa SQL). |

---

## 3. Plan de Mitigación, Monitoreo y Gestión de Riesgos — RMMM (Pressman Cap. 25)

| Riesgo Identificado | Prob. | Impacto | Estrategia de Mitigación Implementada |
| :--- | :---: | :---: | :--- |
| **R-01: Saturación total de red 4G/5G en estadio lleno** | Alta | Crítico | Despliegue híbrido con Hotspot LAN Windows/Router TP-Link (`network_manager.py`) + `OfflineQueueService` con auto-sync. |
| **R-02: Sobrescritura concurrente entre campo y médico ACV** | Media | Alto | Fusión profunda sin nulos (`_merge_profundo_sin_nulos`) e incremento atómico de columna `version` sobre SQLite WAL. |
| **R-03: Sub-triaje humano bajo estrés en emergencia masiva** | Media | Crítico | Árbol clínico interactivo `evaluarAlgoritmoSTART` integrado en terminal móvil y puesto ACV. |
| **R-04: Borrado accidental de widgets en el Centro de Mando** | Media | Medio | Modo `🔒 Diseño Seguro` activado por defecto en `UiStateService`; controles de edición ocultos durante la operación. |
| **R-05: Exposición de credenciales o secuestro de API** | Baja | Crítico | Secretos aislados en `.env` (`chmod 600`), contraseñas `PBKDF2-SHA256`, tokens `HMAC` y validación `Depends(exigir_clave_pmu)`. |

---

## 4. Estrategia SQA y Matriz de Trazabilidad de Pruebas (RTM — Pressman Cap. 19–23)

| Requisito | Caso de Prueba Automatizado | Herramienta / Suite | Técnica de Caja |
| :--- | :--- | :--- | :--- |
| **RF-02** (Cédula Módulo 10) | `validarCedulaEcuatoriana` (provincias, 3er dígito, verificador) | Vitest (`clinical.util.spec.ts`) | Partición de Equivalencia + Valores Límite |
| **RF-03** (Algoritmo START) | `evaluarAlgoritmoSTART` (6 caminos independientes $V(G)=6$) | Vitest (`clinical.util.spec.ts`) | Caja Blanca — Ruta Básica de McCabe |
| **RF-04** (Cola Offline) | `OfflineQueueService` (deduplicación, flush y re-encolado en fallo) | Vitest (`offline-queue.service.spec.ts`) | Transición de Estados |
| **RF-06** (Escala Glasgow) | `calcularEscalaGlasgow` (cotas `[3..15]` y severidad TCE) | Vitest (`clinical.util.spec.ts`) | Análisis de Valores Límite |
| **RF-07** (Multievento) | `test_multievento_aislamiento_e_historial` | Pytest (`backend/tests/test_api.py`) | Integración End-to-End API + BD |
| **RF-09** (Merge Concurrente) | `test_merge_concurrente_detalles_json_sin_perdida_de_datos` | Pytest (`backend/tests/test_api.py`) | Concurrencia e Integridad Transaccional |
| **Seguridad RBAC / Cripto** | `test_criptografia_pbkdf2_y_login_individual` + `test_endpoints_administrativos...` | Pytest (`backend/tests/test_api.py`) | Seguridad Negativa (`401`) y Criptografía |
| **RF-10** (DuckDB 24h & Excel) | `test_analitica_duckdb_normalizacion_24h_y_exportacion_excel` | Pytest (`backend/tests/test_api.py`) | Integración OLAP y Formato Binario `.xlsx` |
