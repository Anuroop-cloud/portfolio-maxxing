"""Portfolio API (FastAPI). Public: site content, public resume, media.
Admin (session cookie): content, theme, media upload, resume + versions, AI settings + tailoring."""
import json

from bson import ObjectId
from bson.errors import InvalidId
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import JSONResponse, PlainTextResponse
from pydantic import BaseModel, Field, ValidationError

from . import ai, config
from .db import get_db, utcnow
from .resume_tex import render_tex
from .schemas import AISettingsIn, PortfolioContent, Resume, ResumeVersionIn, SiteSettings, TailorIn
from .security import (check_login_allowed, clear_login_failures, client_ip, create_session, decrypt_secret,
                       delete_session, encrypt_secret, enforce_same_origin, record_login_failure, require_admin, verify_password)

app = FastAPI(
    title="Portfolio API",
    docs_url=None if config.IS_PRODUCTION else "/api/docs",
    redoc_url=None, openapi_url=None if config.IS_PRODUCTION else "/api/openapi.json",
)


@app.middleware("http")
async def no_store_for_api(request: Request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/api/admin"):
        response.headers["Cache-Control"] = "no-store"
    return response


# ── Defaults (shipped JSON) ───────────────────────────────────────────────────
def default_content() -> PortfolioContent:
    return PortfolioContent.model_validate(json.loads((config.SHARED_DIR / "portfolio.json").read_text("utf-8")))


def default_resume() -> Resume:
    return Resume.model_validate(json.loads((config.SHARED_DIR / "resume.json").read_text("utf-8")))


def load_site(owner: str) -> SiteSettings:
    doc = get_db().sites.find_one({"owner_id": owner})
    if not doc:
        return SiteSettings(content=default_content())
    return SiteSettings.model_validate({k: doc[k] for k in ("content", "theme", "allowThemeSwitch")})


def load_resume(owner: str) -> Resume:
    doc = get_db().resumes.find_one({"owner_id": owner})
    return Resume.model_validate(doc["resume"]) if doc else default_resume()


# ── Public ────────────────────────────────────────────────────────────────────
@app.get("/api/health")
def health():
    get_db().command("ping")
    return {"ok": True}


@app.get("/api/site")
def public_site(response: Response):
    s = load_site(config.OWNER_ID)
    content = s.content.model_dump()
    if not s.content.person.showPhone:
        content["person"]["phone"] = ""  # never ship a hidden phone number to the browser
    response.headers["Cache-Control"] = "public, max-age=0, s-maxage=60, stale-while-revalidate=300"
    return {"content": content, "theme": s.theme, "allowThemeSwitch": s.allowThemeSwitch}


@app.get("/api/resume")
def public_resume(response: Response):
    r = load_resume(config.OWNER_ID).model_dump()
    r["header"]["phone"] = ""  # public page omits phone; the PDF you download from admin keeps it
    response.headers["Cache-Control"] = "public, max-age=0, s-maxage=60"
    return r


@app.get("/api/media/{media_id}")
def get_media(media_id: str):
    try:
        doc = get_db().media.find_one({"_id": ObjectId(media_id)})
    except InvalidId:
        doc = None
    if not doc:
        raise HTTPException(404, "Not found")
    return Response(content=bytes(doc["data"]), media_type=doc["content_type"], headers={
        "Cache-Control": "public, max-age=31536000, immutable",  # ids are never reused
        "X-Content-Type-Options": "nosniff",
    })


# ── Auth ──────────────────────────────────────────────────────────────────────
class LoginIn(BaseModel):
    password: str = Field(max_length=200)


def _set_cookie(response: Response, token: str, max_age: int) -> None:
    response.set_cookie(config.SESSION_COOKIE, token, max_age=max_age, httponly=True,
                        secure=config.IS_PRODUCTION, samesite="strict", path="/api")


@app.post("/api/admin/login")
def login(body: LoginIn, request: Request, response: Response):
    enforce_same_origin(request)
    if not config.ADMIN_PASSWORD_HASH:
        raise HTTPException(503, "Admin is not configured. Run `python -m backend.setup` and set ADMIN_PASSWORD_HASH.")
    ip = client_ip(request)
    check_login_allowed(ip)
    if not verify_password(body.password, config.ADMIN_PASSWORD_HASH):
        record_login_failure(ip)
        raise HTTPException(401, "Wrong password.")
    clear_login_failures(ip)
    _set_cookie(response, create_session(config.OWNER_ID), config.SESSION_TTL_SECONDS)
    return {"ok": True}


@app.post("/api/admin/logout")
def logout(request: Request, response: Response):
    token = request.cookies.get(config.SESSION_COOKIE)
    if token:
        delete_session(token)
    _set_cookie(response, "", 0)
    return {"ok": True}


@app.get("/api/admin/me")
def me(owner: str = Depends(require_admin)):
    return {"owner": owner, "aiKeyStorage": bool(config.APP_SECRET)}


# ── Site content + theme ──────────────────────────────────────────────────────
@app.get("/api/admin/site")
def admin_get_site(owner: str = Depends(require_admin)):
    return load_site(owner).model_dump()


@app.put("/api/admin/site")
def admin_put_site(body: SiteSettings, owner: str = Depends(require_admin)):
    get_db().sites.update_one({"owner_id": owner}, {"$set": {**body.model_dump(), "updated_at": utcnow()}},
                              upsert=True)
    return {"ok": True}


@app.get("/api/admin/defaults")
def admin_defaults(_: str = Depends(require_admin)):
    """Shipped defaults: used as templates for new list items and for 'reset'."""
    return {"content": default_content().model_dump(), "resume": default_resume().model_dump()}


_IMAGE_SIGNATURES = {b"\x89PNG\r\n\x1a\n": "image/png", b"\xff\xd8\xff": "image/jpeg", b"RIFF": "image/webp"}


@app.post("/api/admin/media")
async def upload_media(request: Request, owner: str = Depends(require_admin)):
    data = await request.body()
    if not data:
        raise HTTPException(400, "Empty upload.")
    if len(data) > config.MAX_IMAGE_BYTES:
        raise HTTPException(413, "Image too large (max 4 MB). Compress it, or host videos on YouTube/Loom.")
    # Trust the bytes, not the client's Content-Type: only real PNG/JPEG/WebP are accepted (no SVG -> no XSS).
    ctype = next((t for sig, t in _IMAGE_SIGNATURES.items() if data.startswith(sig)), None)
    if ctype == "image/webp" and data[8:12] != b"WEBP":
        ctype = None
    if not ctype:
        raise HTTPException(415, "Only PNG, JPEG or WebP images.")
    res = get_db().media.insert_one({"owner_id": owner, "data": data, "content_type": ctype,
                                     "size": len(data), "created_at": utcnow()})
    return {"url": f"/api/media/{res.inserted_id}"}


# ── Resume ────────────────────────────────────────────────────────────────────
@app.get("/api/admin/resume")
def admin_get_resume(owner: str = Depends(require_admin)):
    return load_resume(owner).model_dump()


@app.put("/api/admin/resume")
def admin_put_resume(body: Resume, owner: str = Depends(require_admin)):
    get_db().resumes.update_one({"owner_id": owner}, {"$set": {"resume": body.model_dump(), "updated_at": utcnow()}},
                                upsert=True)
    return {"ok": True}


@app.post("/api/admin/resume/tex", response_class=PlainTextResponse)
def admin_render_tex(body: Resume, _: str = Depends(require_admin)):
    return PlainTextResponse(render_tex(body), media_type="application/x-tex; charset=utf-8")


def _version_out(doc: dict, full: bool = False) -> dict:
    out = {"id": str(doc["_id"]), "title": doc["title"], "company": doc.get("company", ""),
           "createdAt": doc["created_at"].isoformat() + "Z"}
    if full:
        out.update(jobDescription=doc.get("jobDescription", ""), resume=doc["resume"])
    return out


@app.get("/api/admin/resume/versions")
def list_versions(owner: str = Depends(require_admin)):
    docs = get_db().resume_versions.find({"owner_id": owner}, {"resume": 0, "jobDescription": 0}) \
        .sort("created_at", -1).limit(200)
    return [_version_out(d) for d in docs]


@app.post("/api/admin/resume/versions")
def create_version(body: ResumeVersionIn, owner: str = Depends(require_admin)):
    errors, _ = ai.honesty_check(load_resume(owner), body.resume)
    if errors:  # enforced server-side too, not just by the UI
        raise HTTPException(422, {"message": "This version contains things not in your master resume.", "errors": errors})
    doc = {**body.model_dump(), "owner_id": owner, "created_at": utcnow()}
    res = get_db().resume_versions.insert_one(doc)
    return {"id": str(res.inserted_id)}


def _find_version(owner: str, vid: str) -> dict:
    try:
        doc = get_db().resume_versions.find_one({"_id": ObjectId(vid), "owner_id": owner})
    except InvalidId:
        doc = None
    if not doc:
        raise HTTPException(404, "Version not found.")
    return doc


@app.get("/api/admin/resume/versions/{vid}")
def get_version(vid: str, owner: str = Depends(require_admin)):
    return _version_out(_find_version(owner, vid), full=True)


@app.delete("/api/admin/resume/versions/{vid}")
def delete_version(vid: str, owner: str = Depends(require_admin)):
    _find_version(owner, vid)
    get_db().resume_versions.delete_one({"_id": ObjectId(vid), "owner_id": owner})
    return {"ok": True}


# ── AI ────────────────────────────────────────────────────────────────────────
def _ai_doc(owner: str) -> dict:
    return get_db().ai_settings.find_one({"owner_id": owner}) or {}


@app.get("/api/admin/ai/settings")
def get_ai_settings(owner: str = Depends(require_admin)):
    d = _ai_doc(owner)
    provider = d.get("provider", "anthropic")
    return {"provider": provider, "model": d.get("model", ""), "defaultModels": ai.DEFAULT_MODELS,
            "hasKey": bool(d.get("key_enc")), "keyHint": d.get("key_hint", ""),
            "storageAvailable": bool(config.APP_SECRET)}


@app.put("/api/admin/ai/settings")
def put_ai_settings(body: AISettingsIn, owner: str = Depends(require_admin)):
    update: dict = {"provider": body.provider, "model": body.model.strip(), "updated_at": utcnow()}
    if body.clearKey:
        update.update(key_enc="", key_hint="")
    elif body.apiKey.strip():
        key = body.apiKey.strip()
        update.update(key_enc=encrypt_secret(key), key_hint=f"…{key[-4:]}")  # only the last 4 are ever shown
    get_db().ai_settings.update_one({"owner_id": owner}, {"$set": update}, upsert=True)
    return get_ai_settings(owner)


def _key_or_400(owner: str) -> tuple[str, str, str]:
    d = _ai_doc(owner)
    if not d.get("key_enc"):
        raise HTTPException(400, "Add your Claude or OpenAI API key in Settings first.")
    return d.get("provider", "anthropic"), decrypt_secret(d["key_enc"]), d.get("model", "")


@app.post("/api/admin/ai/test")
def test_ai(owner: str = Depends(require_admin)):
    provider, key, model = _key_or_400(owner)
    return {"ok": True, "reply": ai.test_key(provider, key, model),
            "model": model or ai.DEFAULT_MODELS[provider]}


@app.post("/api/admin/ai/tailor")
def tailor(body: TailorIn, owner: str = Depends(require_admin)):
    provider, key, model = _key_or_400(owner)
    return ai.tailor(provider, key, model, load_resume(owner), body.jobDescription, body.instructions,
                     body.draft, [t.model_dump() for t in body.history])


@app.exception_handler(ValidationError)
def _validation(_: Request, exc: ValidationError):
    return JSONResponse(status_code=422, content={"detail": exc.errors(include_url=False)[:10]})


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("backend.main:app", host=config.API_HOST, port=config.API_PORT, reload=not config.IS_PRODUCTION)
