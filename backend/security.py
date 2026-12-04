"""Password hashing, sessions, rate limiting, CSRF origin check, and secret encryption."""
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
# Verifying against this when the account doesn't exist keeps response time the same,
# so login timing doesn't reveal which emails are registered.
_DUMMY_HASH = ""


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    dk = hashlib.scrypt(password.encode(), salt=salt, n=_N, r=_R, p=_P, dklen=32)
    b64 = lambda b: base64.b64encode(b).decode()  # noqa: E731
    return f"scrypt${_N}${_R}${_P}${b64(salt)}${b64(dk)}"


def verify_password(password: str, stored: str | None) -> bool:
    global _DUMMY_HASH
    if not stored:
        _DUMMY_HASH = _DUMMY_HASH or hash_password(secrets.token_hex(8))
        stored, password = _DUMMY_HASH, password + "\0"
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


# ── Rate limiting, stored in Mongo so it holds across serverless instances ─────────
def rate_count(bucket: str, key: str, window_s: int) -> int:
    since = utcnow() - timedelta(seconds=window_s)
    return get_db().rate_events.count_documents({"bucket": bucket, "key": key, "at": {"$gte": since}})


def rate_hit(bucket: str, key: str) -> None:
    get_db().rate_events.insert_one({"bucket": bucket, "key": key, "at": utcnow()})


def rate_clear(bucket: str, key: str) -> None:
    get_db().rate_events.delete_many({"bucket": bucket, "key": key})


def rate_limit(bucket: str, key: str, limit: int, window_s: int, message: str) -> None:
    """Count this call and refuse once `limit` calls happened inside the window."""
    if rate_count(bucket, key, window_s) >= limit:
        raise HTTPException(429, message)
    rate_hit(bucket, key)


def check_login_allowed(ip: str, email: str) -> None:
    # Two buckets: per IP (one attacker, many accounts) and per account (many IPs, one victim).
    for bucket, key in (("login_ip", ip), ("login_acct", email)):
        if rate_count(bucket, key, config.LOGIN_WINDOW_SECONDS) >= config.LOGIN_MAX_FAILURES:
            raise HTTPException(429, "Too many failed attempts. Try again in 15 minutes.")


def record_login_failure(ip: str, email: str) -> None:
    rate_hit("login_ip", ip)
    rate_hit("login_acct", email)


def clear_login_failures(ip: str, email: str) -> None:
    rate_clear("login_ip", ip)
    rate_clear("login_acct", email)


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


def delete_all_sessions(owner_id: str) -> None:
    get_db().sessions.delete_many({"owner_id": owner_id})


def session_owner(request: Request) -> str | None:
    token = request.cookies.get(config.SESSION_COOKIE)
    if not token:
        return None
    doc = get_db().sessions.find_one({"_id": _token_id(token)})
    if not doc or doc["expires_at"] < utcnow():  # TTL deletion is lazy; check expiry ourselves
        return None
    return doc["owner_id"]


def require_user(request: Request) -> str:
    """FastAPI dependency: returns the signed-in user's id (owner_id) or raises 401.
    Also enforces same-origin on writes."""
    enforce_same_origin(request)
    owner = session_owner(request)
    if not owner:
        raise HTTPException(401, "Not signed in.")
    return owner


def set_session_cookie(response, token: str, max_age: int) -> None:
    response.set_cookie(config.SESSION_COOKIE, token, max_age=max_age, httponly=True,
                        secure=config.IS_PRODUCTION, samesite="strict", path="/api")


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


# ── Encryption for stored secrets (Fernet = AES-128-CBC + HMAC) ───────────────────
def _fernet():
    if not config.APP_SECRET:
        raise HTTPException(503, "APP_SECRET is not set, so secrets cannot be stored securely. Run `python -m backend.setup`.")
    from cryptography.fernet import Fernet
    return Fernet(config.APP_SECRET.encode())


def encrypt_secret(value: str) -> str:
    return _fernet().encrypt(value.encode()).decode()


def decrypt_secret(token: str) -> str:
    from cryptography.fernet import InvalidToken
    try:
        return _fernet().decrypt(token.encode()).decode()
    except InvalidToken:
        raise HTTPException(500, "A stored secret cannot be decrypted (APP_SECRET changed?). Save it again.")


def random_token(nbytes: int = 9) -> str:
    return secrets.token_urlsafe(nbytes)
