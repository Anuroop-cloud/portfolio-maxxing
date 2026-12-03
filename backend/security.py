"""Password hashing, sessions, login throttling, CSRF origin check, and secret encryption."""
import base64
import hashlib
import hmac
import secrets
from datetime import timedelta
from urllib.parse import urlparse

from fastapi import HTTPException, Request

from . import config
from .db import get_db, utcnow

# ── Passwords: stdlib scrypt (memory-hard), format scrypt$n$r$p$salt$hash ──────────
_N, _R, _P = 2 ** 14, 8, 1


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode(), salt=salt, n=_N, r=_R, p=_P, dklen=32)
    b64 = lambda b: base64.b64encode(b).decode()
    return f"scrypt${_N}${_R}${_P}${b64(salt)}${b64(dk)}"


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, n, r, p, salt, expected = stored.split("$")
        if scheme != "scrypt":
            return False
        dk = hashlib.scrypt(password.encode(), salt=base64.b64decode(salt), n=int(n), r=int(r), p=int(p),
                            dklen=len(base64.b64decode(expected)))
        return hmac.compare_digest(dk, base64.b64decode(expected))
    except (ValueError, TypeError):
        return False


# ── Client IP (Vercel sets x-real-ip / x-forwarded-for; locally it's the socket) ────
def client_ip(request: Request) -> str:
    real = request.headers.get("x-real-ip")
    if real:
        return real.strip()
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


# ── Login throttling, stored in Mongo so it holds across serverless instances ──────
def check_login_allowed(ip: str) -> None:
    since = utcnow() - timedelta(seconds=config.LOGIN_WINDOW_SECONDS)
    if get_db().login_failures.count_documents({"ip": ip, "at": {"$gte": since}}) >= config.LOGIN_MAX_FAILURES:
        raise HTTPException(429, "Too many failed attempts. Try again in 15 minutes.")


def record_login_failure(ip: str) -> None:
    get_db().login_failures.insert_one({"ip": ip, "at": utcnow()})


def clear_login_failures(ip: str) -> None:
    get_db().login_failures.delete_many({"ip": ip})


# ── Sessions: random token in an HttpOnly cookie; only its SHA-256 is stored ──────
def _token_id(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def create_session(owner_id: str) -> str:
    token = secrets.token_urlsafe(32)
    get_db().sessions.insert_one({
        "_id": _token_id(token), "owner_id": owner_id, "created_at": utcnow(),
        "expires_at": utcnow() + timedelta(seconds=config.SESSION_TTL_SECONDS),
    })
    return token


def delete_session(token: str) -> None:
    get_db().sessions.delete_one({"_id": _token_id(token)})


def require_admin(request: Request) -> str:
    """FastAPI dependency: returns owner_id or raises 401. Also enforces same-origin on writes."""
    enforce_same_origin(request)
    token = request.cookies.get(config.SESSION_COOKIE)
    if not token:
        raise HTTPException(401, "Not signed in.")
    doc = get_db().sessions.find_one({"_id": _token_id(token)})
    if not doc or doc["expires_at"] < utcnow():  # TTL deletion is lazy; check expiry ourselves
        raise HTTPException(401, "Session expired.")
    return doc["owner_id"]


def enforce_same_origin(request: Request) -> None:
    """CSRF defence in depth (the cookie is already SameSite=Strict).
    Browsers send Origin on POST/PUT/DELETE; if present it must match this host."""
    if request.method in ("GET", "HEAD", "OPTIONS"):
        return
    origin = request.headers.get("origin")
    if origin:
        # Behind a proxy (Vercel, Vite dev server) the public host may arrive as X-Forwarded-Host.
        hosts = {request.headers.get("host", ""), request.headers.get("x-forwarded-host", "").split(",")[0].strip()}
        if urlparse(origin).netloc not in hosts - {""}:
            raise HTTPException(403, "Cross-origin request blocked.")
    elif request.headers.get("sec-fetch-site") not in (None, "same-origin", "none"):
        raise HTTPException(403, "Cross-origin request blocked.")


# ── Encryption for stored provider API keys (Fernet = AES-128-CBC + HMAC) ──────────
def _fernet():
    if not config.APP_SECRET:
        raise HTTPException(503, "APP_SECRET is not set, so API keys cannot be stored securely. Run `python -m backend.setup`.")
    from cryptography.fernet import Fernet
    return Fernet(config.APP_SECRET.encode())


def encrypt_secret(value: str) -> str:
    return _fernet().encrypt(value.encode()).decode()


def decrypt_secret(token: str) -> str:
    from cryptography.fernet import InvalidToken
    try:
        return _fernet().decrypt(token.encode()).decode()
    except InvalidToken:
        raise HTTPException(500, "Stored API key cannot be decrypted (APP_SECRET changed?). Save the key again.")
