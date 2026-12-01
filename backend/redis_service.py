import os
import time
import json
import logging
from typing import Dict, Any, List, Optional

logger = logging.getLogger("sepam.redis")

try:
    import redis
    REDIS_AVAILABLE = True
except ImportError:
    REDIS_AVAILABLE = False
    logger.warning("Libreria 'redis' no instalada. Redis estara deshabilitado.")


class RedisService:
    """
    Motor en Memoria Redis 7 Empresarial (v5.0):
    1. Pub/Sub y Cola Circular de Alertas Críticas (<1ms).
    2. Telemetría y Presencia en Vivo de Brigadistas (Heartbeats con TTL).
    3. Tokens Plug & Play de Enrolamiento QR para Brigadistas en Campo.
    4. Escudo Anti-Fuerza Bruta (Rate Limiting por IP/Actor).
    5. Caché Analítico de Alta Velocidad con Fallback Local Transparente.
    """
    RECONNECT_COOLDOWN_SECONDS = 15.0

    def __init__(self, host: str = "127.0.0.1", port: int = 6379, db: int = 0):
        self.host = host
        self.port = port
        self.db = db
        self.client: Optional[Any] = None
        self._last_attempt_ts: float = 0.0
        # Almacenes en memoria de respaldo cuando se opera en Laptop Hotspot sin demonio Redis
        self._fallback_presencia: Dict[str, Dict[str, Any]] = {}
        self._fallback_onboarding: Dict[str, Dict[str, Any]] = {}
        self._fallback_ratelimit: Dict[str, Dict[str, Any]] = {}
        self._conectar()

    def _conectar(self):
        if not REDIS_AVAILABLE or os.getenv("SEPAM_DISABLE_REDIS", "").strip() == "1":
            self.client = None
            return
        self._last_attempt_ts = time.monotonic()
        try:
            self.client = redis.Redis(
                host=self.host,
                port=self.port,
                db=self.db,
                decode_responses=True,
                socket_connect_timeout=0.4,
                socket_timeout=0.5
            )
            self.client.ping()
            logger.info("Conectado exitosamente a Redis en %s:%s", self.host, self.port)
        except Exception as e:
            logger.warning("No se pudo conectar a Redis (%s). Modo fallback en RAM activo.", e)
            self.client = None

    def is_online(self) -> bool:
        if os.getenv("SEPAM_DISABLE_REDIS", "").strip() == "1":
            return False
        if not self.client:
            if (time.monotonic() - self._last_attempt_ts) < self.RECONNECT_COOLDOWN_SECONDS:
                return False
            self._conectar()
        if not self.client:
            return False
        try:
            return bool(self.client.ping())
        except Exception:
            self.client = None
            self._last_attempt_ts = time.monotonic()
            return False

    def get_info(self) -> Dict[str, Any]:
        activos = self.listar_brigadistas_en_linea()
        if not self.is_online():
            return {
                "estado": "OFFLINE",
                "motor": "Redis 7 (Fallback RAM Activo)",
                "host": f"{self.host}:{self.port}",
                "brigadistas_online": len(activos),
                "modo": "Fallback transparente a RAM + SQLite/DuckDB"
            }
        try:
            t0 = time.perf_counter()
            self.client.ping()
            ping_ms = round((time.perf_counter() - t0) * 1000, 2)
            info = self.client.info("server")
            mem = self.client.info("memory")
            stats = self.client.info("stats")
            keys_sepam = self.client.keys("sepam:*")
            alertas_len = self.client.llen("sepam:alertas:recientes")
            onboarding_keys = [k for k in keys_sepam if k.startswith("sepam:onboarding:")]
            hits = int(stats.get("keyspace_hits", 0))
            misses = int(stats.get("keyspace_misses", 0))
            hit_rate = round((hits / (hits + misses)) * 100, 1) if (hits + misses) > 0 else 100.0

            return {
                "estado": "ONLINE",
                "motor": "Redis 7 Enterprise (Pub/Sub + Presencia + RateLimit + Cache)",
                "version": info.get("redis_version", "7.x"),
                "ping_ms": ping_ms,
                "uptime_dias": round(info.get("uptime_in_seconds", 0) / 86400, 1),
                "memoria_usada": mem.get("used_memory_human", "N/A"),
                "claves_totales_sepam": len(keys_sepam),
                "brigadistas_online": len(activos),
                "alertas_en_cola": alertas_len,
                "pases_qr_activos": len(onboarding_keys),
                "cache_hit_rate_pct": hit_rate,
                "canales_pubsub": "sepam:alertas, sepam:presencia, sepam:onboarding",
                "rol": "Alertas <1ms • Presencia Brigadistas • QR Onboarding • Escudo PIN"
            }
        except Exception as e:
            return {"estado": "ERROR", "detalle": str(e), "brigadistas_online": len(activos)}

    # ==================== 1. ALERTAS CRÍTICAS PUB/SUB ====================

    def publicar_alerta(self, alerta: Dict[str, Any]) -> bool:
        if not self.is_online():
            return False
        try:
            payload = json.dumps(alerta, ensure_ascii=False)
            self.client.publish("sepam:alertas", payload)
            self.client.lpush("sepam:alertas:recientes", payload)
            self.client.ltrim("sepam:alertas:recientes", 0, 49)
            return True
        except Exception as e:
            logger.error("Error al publicar alerta en Redis: %s", e)
            return False

    def obtener_alertas_recientes(self, limite: int = 15) -> List[Dict[str, Any]]:
        if not self.is_online():
            return []
        try:
            elementos = self.client.lrange("sepam:alertas:recientes", 0, limite - 1)
            return [json.loads(x) for x in elementos]
        except Exception:
            return []

    # ==================== 2. PRESENCIA EN VIVO DE BRIGADISTAS ====================

    def registrar_heartbeat_brigadista(self, brigadista_id: str, datos: Dict[str, Any], ttl_segundos: int = 90) -> bool:
        ahora = int(time.time())
        registro = {
            **datos,
            "brigadista_id": brigadista_id,
            "ultimo_latido_ts": ahora,
            "expira_ts": ahora + ttl_segundos
        }
        if self.is_online():
            try:
                self.client.setex(
                    f"sepam:presencia:{brigadista_id}",
                    ttl_segundos,
                    json.dumps(registro, ensure_ascii=False)
                )
                return True
            except Exception:
                pass
        self._fallback_presencia[brigadista_id] = registro
        return True

    def listar_brigadistas_en_linea(self) -> List[Dict[str, Any]]:
        ahora = int(time.time())
        activos: List[Dict[str, Any]] = []
        if self.is_online():
            try:
                claves = self.client.keys("sepam:presencia:*")
                if claves:
                    valores = self.client.mget(claves)
                    for val in valores:
                        if val:
                            item = json.loads(val)
                            item["segundos_desde_latido"] = max(0, ahora - int(item.get("ultimo_latido_ts", ahora)))
                            activos.append(item)
                return sorted(activos, key=lambda x: x.get("ultimo_latido_ts", 0), reverse=True)
            except Exception:
                pass

        expirados = [k for k, v in self._fallback_presencia.items() if int(v.get("expira_ts", 0)) < ahora]
        for k in expirados:
            self._fallback_presencia.pop(k, None)
        for v in self._fallback_presencia.values():
            copia = dict(v)
            copia["segundos_desde_latido"] = max(0, ahora - int(copia.get("ultimo_latido_ts", ahora)))
            activos.append(copia)
        return sorted(activos, key=lambda x: x.get("ultimo_latido_ts", 0), reverse=True)

    # ==================== 3. PASES QR DE ENROLAMIENTO PLUG & PLAY ====================

    def guardar_token_onboarding(self, token: str, datos: Dict[str, Any], ttl_segundos: int = 43200) -> bool:
        ahora = int(time.time())
        payload = {**datos, "token": token, "expira_ts": ahora + ttl_segundos}
        if self.is_online():
            try:
                self.client.setex(f"sepam:onboarding:{token}", ttl_segundos, json.dumps(payload, ensure_ascii=False))
                return True
            except Exception:
                pass
        self._fallback_onboarding[token] = payload
        return True

    def obtener_token_onboarding(self, token: str) -> Optional[Dict[str, Any]]:
        if self.is_online():
            try:
                val = self.client.get(f"sepam:onboarding:{token}")
                if val:
                    return json.loads(val)
            except Exception:
                pass
        datos = self._fallback_onboarding.get(token)
        if datos and int(datos.get("expira_ts", 0)) >= int(time.time()):
            return datos
        return None

    # ==================== 4. ESCUDO ANTI-FUERZA BRUTA (RATE LIMIT) ====================

    def verificar_rate_limit(self, identificador: str, max_intentos: int = 12, ventana_segundos: int = 300) -> bool:
        """Devuelve True si se permite el intento, False si superó el umbral de seguridad."""
        clave = f"sepam:ratelimit:{identificador}"
        if self.is_online():
            try:
                actual = self.client.incr(clave)
                if actual == 1:
                    self.client.expire(clave, ventana_segundos)
                return actual <= max_intentos
            except Exception:
                return True

        ahora = int(time.time())
        item = self._fallback_ratelimit.get(identificador)
        if not item or item["expira_ts"] < ahora:
            self._fallback_ratelimit[identificador] = {"conteo": 1, "expira_ts": ahora + ventana_segundos}
            return True
        item["conteo"] += 1
        return item["conteo"] <= max_intentos

    def limpiar_rate_limit(self, identificador: str):
        if self.is_online():
            try:
                self.client.delete(f"sepam:ratelimit:{identificador}")
            except Exception:
                pass
        self._fallback_ratelimit.pop(identificador, None)

    # ==================== 5. CACHÉ ANALÍTICO Y LIMPIEZA OPERATIVA ====================

    def set_cache_metricas(self, metricas: Dict[str, Any], ttl_segundos: int = 8, sufijo: str = "resumen_metricas") -> bool:
        if not self.is_online():
            return False
        try:
            self.client.setex(f"sepam:cache:{sufijo}", ttl_segundos, json.dumps(metricas, ensure_ascii=False))
            return True
        except Exception:
            return False

    def get_cache_metricas(self, sufijo: str = "resumen_metricas") -> Optional[Dict[str, Any]]:
        if not self.is_online():
            return None
        try:
            val = self.client.get(f"sepam:cache:{sufijo}")
            return json.loads(val) if val else None
        except Exception:
            return None

    def invalidar_cache(self):
        if self.is_online():
            try:
                self.client.delete("sepam:cache:resumen_metricas", "sepam:cache:ejecutiva")
            except Exception:
                pass

    def limpiar_estado_operativo(self):
        """Limpia alertas activas y cachés en Redis al reiniciar/limpiar el Dashboard."""
        if self.is_online():
            try:
                self.client.delete("sepam:alertas:recientes", "sepam:cache:resumen_metricas", "sepam:cache:ejecutiva")
            except Exception:
                pass

    # ==================== 6. CLAVES TEMPORALES PMU (TELEGRAM 2H) ====================

    def guardar_clave_acceso(self, clave: str, datos: Dict[str, Any], ttl_segundos: int = 7200) -> bool:
        if not self.is_online():
            return False
        try:
            self.client.setex(f"sepam:auth:key:{clave}", ttl_segundos, json.dumps(datos, ensure_ascii=False))
            return True
        except Exception:
            return False

    def obtener_clave_acceso(self, clave: str) -> Optional[Dict[str, Any]]:
        if not self.is_online():
            return None
        try:
            val = self.client.get(f"sepam:auth:key:{clave}")
            return json.loads(val) if val else None
        except Exception:
            return None

    def obtener_ttl_clave(self, clave: str) -> int:
        if not self.is_online():
            return -2
        try:
            return self.client.ttl(f"sepam:auth:key:{clave}")
        except Exception:
            return -2

    def revocar_clave_acceso(self, clave: str) -> bool:
        if not self.is_online():
            return False
        try:
            self.client.delete(f"sepam:auth:key:{clave}")
            return True
        except Exception:
            return False


redis_service = RedisService()
