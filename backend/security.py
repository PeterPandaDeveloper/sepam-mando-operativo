import os
import hmac
import json
import time
import base64
import secrets
import hashlib
from typing import Optional, Dict, Any

DEFAULT_PBKDF2_ITERATIONS = 260_000
TOKEN_TTL_SECONDS = 8 * 3600  # 8 horas de turno operativo


def _pbkdf2_iterations() -> int:
    try:
        return max(1_000, int(os.getenv("SEPAM_PBKDF2_ITERATIONS", str(DEFAULT_PBKDF2_ITERATIONS))))
    except ValueError:
        return DEFAULT_PBKDF2_ITERATIONS


def _secret_key() -> bytes:
    raw = os.getenv("SEPAM_SECRET_KEY", "").strip()
    if not raw:
        raw = os.getenv("SEPAM_MASTER_KEY", "SEPAM-HMAC-SECRET-2026-ECUADOR").strip()
    return raw.encode("utf-8")


def hash_password(plain: str) -> str:
    """Genera un hash criptográfico PBKDF2-HMAC-SHA256 con salt aleatorio de 128 bits."""
    if plain.startswith("pbkdf2_sha256$"):
        return plain
    iters = _pbkdf2_iterations()
    salt = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac(
        "sha256",
        plain.encode("utf-8"),
        salt.encode("utf-8"),
        iters
    )
    return f"pbkdf2_sha256${iters}${salt}${dk.hex()}"


def verify_password(plain: str, stored: str) -> bool:
    """Verifica contraseña en tiempo constante soportando hashes PBKDF2 y migración legacy."""
    if not plain or not stored:
        return False
    if stored.startswith("pbkdf2_sha256$"):
        try:
            _, iter_str, salt, hex_hash = stored.split("$", 3)
            dk = hashlib.pbkdf2_hmac(
                "sha256",
                plain.encode("utf-8"),
                salt.encode("utf-8"),
                int(iter_str)
            )
            return hmac.compare_digest(dk.hex(), hex_hash)
        except Exception:
            return False
    return hmac.compare_digest(plain.encode("utf-8"), stored.encode("utf-8"))


def crear_token_sesion(sub: str, rol: str, nombre: str = "", ttl_segundos: int = TOKEN_TTL_SECONDS) -> str:
    """Emite un token firmado con HMAC-SHA256 estilo JWT compacto sin dependencias externas."""
    ahora = int(time.time())
    payload = {
        "sub": sub,
        "rol": rol,
        "nombre": nombre,
        "iat": ahora,
        "exp": ahora + ttl_segundos
    }
    payload_b64 = base64.urlsafe_b64encode(
        json.dumps(payload, separators=(",", ":")).encode("utf-8")
    ).decode("ascii").rstrip("=")
    firma = hmac.new(_secret_key(), payload_b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{payload_b64}.{firma}"


def verificar_token_sesion(token: str) -> Optional[Dict[str, Any]]:
    """Valida firma HMAC y expiración de un token de sesión."""
    if not token or "." not in token:
        return None
    try:
        payload_b64, firma_recibida = token.split(".", 1)
        firma_esperada = hmac.new(_secret_key(), payload_b64.encode("ascii"), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(firma_recibida, firma_esperada):
            return None
        padding = "=" * (-len(payload_b64) % 4)
        datos = json.loads(base64.urlsafe_b64decode(payload_b64 + padding).decode("utf-8"))
        if int(datos.get("exp", 0)) < int(time.time()):
            return None
        return datos
    except Exception:
        return None
