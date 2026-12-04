"""Accounts: email+password sign-up/login, Google sign-in, username, password change, deletion.

Security notes (worth being able to explain):
  * Emails are lower-cased and unique. Login failures are limited per IP and per account.
  * Login and signup return the same error for "no such account" and "wrong password", and
    verify_password runs a dummy hash when there's no account, so neither text nor timing
    reveals who is registered. (Signup does reveal "email taken" — unavoidable without email
    verification; it is rate-limited per IP.)
  * Google sign-in links to an existing account by email only because Google verified that
    email. If that account was made with a password and never verified, we treat Google as the
    proof of ownership: the password is removed and every session is revoked, which defeats
    "pre-account-hijacking" (someone registering your email first and waiting).
"""
import secrets
from urllib.parse import urlencode

import httpx
from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from pymongo.errors import DuplicateKeyError

from . import config
from .content import blank_content, blank_resume, save_resume, save_site
from .db import USER_COLLECTIONS, get_db, iso, utcnow
from .schemas import DeleteAccountIn, LoginIn, PasswordChangeIn, SignupIn, SiteSettings, UsernameIn
from .security import (check_login_allowed, clear_login_failures, client_ip, create_session, delete_all_sessions,
                       delete_session, enforce_same_origin, hash_password, rate_limit, record_login_failure,
                       require_user, set_session_cookie, verify_password)

router = APIRouter()

RESERVED = {
    "admin", "administrator", "api", "app", "apps", "assets", "auth", "billing", "blog", "dashboard", "docs",
    "help", "home", "login", "logout", "me", "new", "null", "pricing", "privacy", "r", "resume", "root",
    "settings", "signin", "signup", "static", "status", "support", "terms", "u", "undefined", "www", "about",
    "account", "proofolio", "team", "jobs", "careers", "security",
}


def oid(owner: str) -> ObjectId:
    try:
        return ObjectId(owner)
    except Exception:  # noqa: BLE001
        raise HTTPException(401, "Not signed in.")


def get_user(owner: str) -> dict:
    user = get_db().users.find_one({"_id": oid(owner)})
    if not user:
        raise HTTPException(401, "Account not found.")
    return user


def public_user(u: dict) -> dict:
    gh = u.get("github") or {}
    return {
        "id": str(u["_id"]), "email": u["email"], "username": u.get("username") or "", "name": u.get("name", ""),
        "hasPassword": bool(u.get("password_hash")), "google": bool(u.get("google_sub")),
        "github": {"login": gh.get("login", ""), "connected": bool(gh.get("token_enc")), "username": gh.get("username", "")},
        "plan": u.get("plan", "free"), "createdAt": iso(u.get("created_at")),
        "aiKeyStorage": bool(config.APP_SECRET),
    }


def _check_username(username: str, owner: str | None = None) -> None:
    if username in RESERVED:
        raise HTTPException(409, "That username is reserved. Try another.")
    existing = get_db().users.find_one({"username": username}, {"_id": 1})
    if existing and str(existing["_id"]) != owner:
        raise HTTPException(409, "That username is taken.")


def _new_user(email: str, *, username: str | None, name: str, password_hash: str | None,
              google_sub: str | None, email_verified: bool) -> str:
    doc = {"email": email, "username": username, "name": name, "password_hash": password_hash,
           "google_sub": google_sub, "email_verified": email_verified, "plan": "free", "created_at": utcnow()}
    try:
        res = get_db().users.insert_one(doc)
    except DuplicateKeyError:
        raise HTTPException(409, "An account with that email or username already exists.")
    owner = str(res.inserted_id)
    # Start everyone with an empty workspace (never someone else's sample content).
    save_site(owner, SiteSettings(content=blank_content(name)))
    save_resume(owner, blank_resume(name, email))
    return owner


def _login_response(response: Response, owner: str) -> None:
    set_session_cookie(response, create_session(owner), config.SESSION_TTL_SECONDS)
    get_db().users.update_one({"_id": ObjectId(owner)}, {"$set": {"last_login_at": utcnow()}})


@router.get("/api/auth/config")
def auth_config():
    return {"appName": config.APP_NAME, "google": bool(config.GOOGLE_CLIENT_ID and config.GOOGLE_CLIENT_SECRET),
            "githubOAuth": bool(config.GITHUB_CLIENT_ID and config.GITHUB_CLIENT_SECRET),
            "signupsOpen": config.SIGNUPS_OPEN}


@router.get("/api/auth/username-available")
def username_available(username: str):
    import re
    from .schemas import USERNAME_RE
    if not (3 <= len(username) <= 30 and re.match(USERNAME_RE, username)):
        return {"available": False, "reason": "3–30 lowercase letters, numbers or single hyphens."}
    if username in RESERVED:
        return {"available": False, "reason": "Reserved."}
    taken = get_db().users.count_documents({"username": username}, limit=1) > 0
    return {"available": not taken, "reason": "Taken." if taken else ""}


@router.post("/api/auth/signup")
def signup(body: SignupIn, request: Request, response: Response):
    enforce_same_origin(request)
    if not config.SIGNUPS_OPEN:
        raise HTTPException(403, "Sign-ups are closed right now.")
    rate_limit("signup_ip", client_ip(request), config.SIGNUPS_PER_IP_PER_HOUR, 3600,
               "Too many sign-ups from this network. Try again in an hour.")
    email = body.email.strip().lower()
    _check_username(body.username)
    if get_db().users.count_documents({"email": email}, limit=1):
        raise HTTPException(409, "An account with that email already exists. Sign in instead.")
    owner = _new_user(email, username=body.username, name=body.name.strip(), password_hash=hash_password(body.password),
                      google_sub=None, email_verified=False)
    _login_response(response, owner)
    return {"ok": True, "user": public_user(get_user(owner))}


@router.post("/api/auth/login")
def login(body: LoginIn, request: Request, response: Response):
    enforce_same_origin(request)
    ip, email = client_ip(request), body.email.strip().lower()
    check_login_allowed(ip, email)
    user = get_db().users.find_one({"email": email})
    if not verify_password(body.password, (user or {}).get("password_hash")):
        record_login_failure(ip, email)
        raise HTTPException(401, "Wrong email or password.")
    clear_login_failures(ip, email)
    _login_response(response, str(user["_id"]))
    return {"ok": True, "user": public_user(user)}


@router.post("/api/auth/logout")
def logout(request: Request, response: Response):
    token = request.cookies.get(config.SESSION_COOKIE)
    if token:
        delete_session(token)
    set_session_cookie(response, "", 0)
    return {"ok": True}


@router.get("/api/me")
def me(owner: str = Depends(require_user)):
    return public_user(get_user(owner))


@router.put("/api/app/account/username")
def set_username(body: UsernameIn, owner: str = Depends(require_user)):
    _check_username(body.username, owner)
    try:
        get_db().users.update_one({"_id": oid(owner)}, {"$set": {"username": body.username}})
    except DuplicateKeyError:
        raise HTTPException(409, "That username is taken.")
    return public_user(get_user(owner))


@router.put("/api/app/account/password")
def change_password(body: PasswordChangeIn, request: Request, response: Response, owner: str = Depends(require_user)):
    user = get_user(owner)
    if user.get("password_hash") and not verify_password(body.current, user["password_hash"]):
        raise HTTPException(400, "Current password is wrong.")
    get_db().users.update_one({"_id": user["_id"]}, {"$set": {"password_hash": hash_password(body.new)}})
    delete_all_sessions(owner)           # sign out every other device…
    _login_response(response, owner)    # …and keep this one signed in
    return {"ok": True}


@router.delete("/api/app/account")
def delete_account(body: DeleteAccountIn, response: Response, owner: str = Depends(require_user)):
    user = get_user(owner)
    expected = user.get("username") or user["email"]
    if body.confirm.strip().lower() != expected.lower():
        raise HTTPException(400, f"Type {expected} to confirm.")
    db = get_db()
    tokens = [d["_id"] for d in db.share_links.find({"owner_id": owner}, {"_id": 1})]
    if tokens:
        db.link_views.delete_many({"token": {"$in": tokens}})
    for name in USER_COLLECTIONS:
        db[name].delete_many({"owner_id": owner})
    db.users.delete_one({"_id": user["_id"]})
    set_session_cookie(response, "", 0)
    return {"ok": True}


# ── Google sign-in (OAuth 2.0 authorization code flow, server side) ───────────
def _redirect_base(request: Request) -> str:
    return config.PUBLIC_URL or str(request.base_url).rstrip("/")


def _set_oauth_cookie(response: Response, value: str) -> None:
    # Lax (not Strict): it must come back on the top-level redirect from Google.
    response.set_cookie(config.OAUTH_COOKIE, value, max_age=600, httponly=True, secure=config.IS_PRODUCTION,
                        samesite="lax", path="/api/auth")


@router.get("/api/auth/google/start")
def google_start(request: Request):
    if not (config.GOOGLE_CLIENT_ID and config.GOOGLE_CLIENT_SECRET):
        raise HTTPException(404, "Google sign-in is not configured.")
    state = secrets.token_urlsafe(24)
    params = {"client_id": config.GOOGLE_CLIENT_ID, "redirect_uri": f"{_redirect_base(request)}/api/auth/google/callback",
              "response_type": "code", "scope": "openid email profile", "state": state, "prompt": "select_account"}
    resp = RedirectResponse("https://accounts.google.com/o/oauth2/v2/auth?" + urlencode(params), status_code=302)
    _set_oauth_cookie(resp, "g:" + state)
    return resp


def google_exchange(code: str, redirect_uri: str) -> dict:
    """Returns Google's userinfo: {sub, email, email_verified, name}. Split out so tests can mock it."""
    tok = httpx.post("https://oauth2.googleapis.com/token", timeout=15, data={
        "code": code, "client_id": config.GOOGLE_CLIENT_ID, "client_secret": config.GOOGLE_CLIENT_SECRET,
        "redirect_uri": redirect_uri, "grant_type": "authorization_code"})
    if tok.status_code != 200:
        raise HTTPException(400, "Google sign-in failed (token exchange).")
    info = httpx.get("https://openidconnect.googleapis.com/v1/userinfo", timeout=15,
                     headers={"authorization": f"Bearer {tok.json().get('access_token', '')}"})
    if info.status_code != 200:
        raise HTTPException(400, "Google sign-in failed (profile).")
    return info.json()


@router.get("/api/auth/google/callback")
def google_callback(request: Request, code: str = "", state: str = "", error: str = ""):
    expected = request.cookies.get(config.OAUTH_COOKIE, "")
    fail = RedirectResponse("/login?error=google", status_code=302)
    _set_oauth_cookie(fail, "")
    if error or not code or not state or not secrets.compare_digest(expected, "g:" + state):
        return fail  # state mismatch = CSRF / login-forgery attempt, or the user cancelled
    info = google_exchange(code, f"{_redirect_base(request)}/api/auth/google/callback")
    email, sub = str(info.get("email", "")).lower(), str(info.get("sub", ""))
    if not sub or not email or not info.get("email_verified"):
        return fail
    db = get_db()
    user = db.users.find_one({"google_sub": sub}) or db.users.find_one({"email": email})
    if user:
        owner = str(user["_id"])
        update: dict = {"google_sub": sub, "email_verified": True}
        if not user.get("google_sub") and not user.get("email_verified") and user.get("password_hash"):
            update["password_hash"] = None   # see module docstring: pre-hijacking defence
            delete_all_sessions(owner)
        db.users.update_one({"_id": user["_id"]}, {"$set": update})
    else:
        if not config.SIGNUPS_OPEN:
            return RedirectResponse("/login?error=closed", status_code=302)
        owner = _new_user(email, username=None, name=str(info.get("name", ""))[:120], password_hash=None,
                          google_sub=sub, email_verified=True)
    resp = RedirectResponse("/app", status_code=302)
    _set_oauth_cookie(resp, "")
    _login_response(resp, owner)
    return resp
