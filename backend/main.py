"""API (FastAPI).

  /api/auth/*, /api/me              accounts (backend/accounts.py)
  /api/public/u/{username}[/resume] published portfolios — anyone can read
  /api/r/{token}                    tracked resume links — anyone with the link; views are counted
  /api/media/{id}                   uploaded images (public by id)
  /api/app/*                        the signed-in user's workspace — every query is scoped by owner_id
  /api/cron/sync                    scheduled GitHub re-sync + agent checks (needs CRON_SECRET)
"""
import re
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode, urlparse

import httpx
from bson import ObjectId
from bson.errors import InvalidId
from fastapi.exceptions import RequestValidationError
from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import JSONResponse, PlainTextResponse, RedirectResponse
from pydantic import ValidationError

from . import agent, ai, coach, config, fit, links
from .accounts import get_user, router as accounts_router
from .content import (load_resume, load_site, merge_resume, norm, project_key, project_to_resume, resume_into_content, save_resume,
                      save_site, slugify, templates)
from .db import get_db, iso, utcnow
from .importers import github as gh
from .importers.linkedin import parse_linkedin_zip
from .importers.resume_pdf import parse_resume_pdf
from .match import match
from .resume_tex import render_tex
from .schemas import (AISettingsIn, ApplyImportIn, DraftBulletsIn, GitHubImportIn, GitHubListIn, Link, MatchIn,
                      AssistIn, MasterProjectIn, Project, Resume, ResumeCheckIn, ResumeVersionIn, RoleResumeIn, ShareLinkIn, Signals, SiteSettings,
                      TailorIn)
from .security import (decrypt_secret, encrypt_secret, random_token, rate_limit, require_user, session_owner)

app = FastAPI(
    title=f"{config.APP_NAME} API",
    docs_url=None if config.IS_PRODUCTION else "/api/docs",
    redoc_url=None, openapi_url=None if config.IS_PRODUCTION else "/api/openapi.json",
)
app.include_router(accounts_router)


@app.middleware("http")
async def no_store_for_private(request: Request, call_next):
    response = await call_next(request)
    if request.url.path.startswith(("/api/app", "/api/me", "/api/auth", "/api/r/")):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(RequestValidationError)
def _request_validation(_: Request, exc: RequestValidationError):
    # FastAPI's default echoes each bad field's "input" back, which for signup is the password.
    # Send only where and what went wrong.
    detail = [{"loc": list(e.get("loc", ())), "msg": e.get("msg", ""), "type": e.get("type", "")} for e in exc.errors()[:10]]
    return JSONResponse(status_code=422, content={"detail": detail})


@app.exception_handler(ValidationError)
def _validation(_: Request, exc: ValidationError):
    return JSONResponse(status_code=422, content={"detail": exc.errors(include_url=False, include_input=False)[:10]})


def _oid(value: str, what: str = "Item") -> ObjectId:
    try:
        return ObjectId(value)
    except (InvalidId, TypeError):
        raise HTTPException(404, f"{what} not found.")


# ═════════════════════════════════ Public ═════════════════════════════════════
@app.get("/api/health")
def health():
    get_db().command("ping")
    return {"ok": True}


def _public_payload(owner: str, username: str) -> dict:
    s = load_site(owner)
    content = s.content.model_dump()
    if not s.content.person.showPhone:
        content["person"]["phone"] = ""  # never ship a hidden phone number to the browser
    # Hidden projects are not sent at all, including where other sections name them as evidence.
    hidden = {p["title"].lower() for p in content["projects"] if p.get("hidden")}
    content["projects"] = [p for p in content["projects"] if not p.get("hidden")]
    for d in content["domains"]:
        d["evidence"] = [e for e in d["evidence"] if e.lower() not in hidden]
    gh_snap = (get_user(owner).get("github") or {}).get("profile") if s.showGitHub else None
    return {"content": content, "theme": s.theme, "allowThemeSwitch": s.allowThemeSwitch, "username": username,
            "published": s.published, "showGitHub": s.showGitHub, "github": gh_snap}


def _owner_by_username(username: str) -> str:
    user = get_db().users.find_one({"username": username.lower()}, {"_id": 1})
    if not user:
        raise HTTPException(404, "No such profile.")
    return str(user["_id"])


@app.get("/api/public/u/{username}")
def public_site(username: str, response: Response):
    owner = _owner_by_username(username)
    payload = _public_payload(owner, username.lower())
    if not payload["published"]:
        raise HTTPException(404, "No such profile.")   # same answer as "doesn't exist": drafts stay private
    response.headers["Cache-Control"] = "public, max-age=0, s-maxage=60, stale-while-revalidate=300"
    return payload


@app.get("/api/public/u/{username}/resume")
def public_resume(username: str, response: Response):
    owner = _owner_by_username(username)
    if not load_site(owner).published:
        raise HTTPException(404, "No such profile.")
    r = links.master(owner).model_dump()
    r["header"]["phone"] = ""
    response.headers["Cache-Control"] = "public, max-age=0, s-maxage=60"
    return r


@app.get("/api/media/{media_id}")
def get_media(media_id: str):
    doc = get_db().media.find_one({"_id": _oid(media_id, "Image")})
    if not doc:
        raise HTTPException(404, "Not found")
    return Response(content=bytes(doc["data"]), media_type=doc["content_type"], headers={
        "Cache-Control": "public, max-age=31536000, immutable",  # ids are never reused
        "X-Content-Type-Options": "nosniff",
    })


_BOT_UA = ("bot", "crawler", "spider", "preview", "slurp", "facebookexternalhit", "embedly", "whatsapp", "slack",
           "discord", "telegram", "headless")


@app.get("/api/r/{token}")
def open_share_link(token: str, request: Request):
    link = get_db().share_links.find_one({"_id": token, "revoked": {"$ne": True}})
    if not link:
        raise HTTPException(404, "This link doesn't exist or was turned off.")
    owner = link["owner_id"]
    if link.get("version_id"):
        v = get_db().resume_versions.find_one({"_id": link["version_id"], "owner_id": owner})
        if not v:
            raise HTTPException(404, "This link doesn't exist or was turned off.")
        resume = links.resolve_version_doc(owner, v)["resume"]
    else:
        resume = links.master(owner).model_dump()
    if not link.get("show_phone"):
        resume["header"]["phone"] = ""
    ua = request.headers.get("user-agent", "").lower()
    is_owner = session_owner(request) == owner
    if not is_owner:
        is_bot = any(b in ua for b in _BOT_UA)
        ref = urlparse(request.headers.get("referer", "")).netloc[:120]
        # Store no IP and no full user agent: counts, time, coarse device, referring site. Enough to be useful.
        get_db().link_views.insert_one({"token": token, "at": utcnow(), "bot": is_bot, "referrer": ref,
                                        "mobile": "mobi" in ua})
        if not is_bot:
            get_db().share_links.update_one({"_id": token}, {"$inc": {"views": 1}, "$set": {"last_view_at": utcnow()}})
    return {"resume": resume, "isOwner": is_owner}


# ═════════════════════════════════ Workspace ══════════════════════════════════
@app.get("/api/app/overview")
def overview(owner: str = Depends(require_user)):
    db = get_db()
    agent.resolve_stale(owner)
    site, resume, user = load_site(owner), links.master(owner), get_user(owner)
    c = site.content
    return {
        "checklist": {
            "username": bool(user.get("username")),
            "resume": bool(resume.experience or resume.projects),
            "github": bool(any(p.source == "github" for p in c.projects)),
            "profile": bool(c.person.headline and c.person.summary),
            "projects": len(c.projects) >= 2,
            "published": site.published,
        },
        "counts": {"projects": len(c.projects), "experience": len(c.experience), "versions":
                   db.resume_versions.count_documents({"owner_id": owner}),
                   "links": db.share_links.count_documents({"owner_id": owner}),
                   "inbox": db.notifications.count_documents({"owner_id": owner, "status": "open"})},
        "views": sum(d.get("views", 0) for d in db.share_links.find({"owner_id": owner}, {"views": 1})),
        "published": site.published, "theme": site.theme,
    }


# ── Site content + theme ──────────────────────────────────────────────────────
@app.get("/api/app/site")
def app_get_site(owner: str = Depends(require_user)):
    return links.load_site_linked(owner).model_dump()   # gives old experience/education entries their ids


@app.put("/api/app/site")
def app_put_site(body: SiteSettings, owner: str = Depends(require_user)):
    if body.published and not get_user(owner).get("username"):
        raise HTTPException(400, "Pick a username before publishing.")
    slugs = [p.slug for p in body.content.projects]
    if len(slugs) != len(set(slugs)):
        raise HTTPException(422, "Two projects have the same slug.")
    # Commit/star counts are the "receipts": only the server (GitHub import/sync) may set them.
    # Whatever the browser sends is replaced by what we stored, matched by slug, then by repo URL.
    stored = load_site(owner).content.projects
    by_slug = {p.slug: p.signals for p in stored}
    by_repo = {p.repo.lower(): p.signals for p in stored if p.repo}
    for p in body.content.projects:
        p.signals = by_slug.get(p.slug) or by_repo.get(p.repo.lower()) or Signals()
    links.ensure_profile_ids(body, load_site(owner))   # new entries keep a stable id resumes can link to
    save_site(owner, body)
    return {"ok": True, "savedAt": iso(utcnow())}


@app.get("/api/app/preview")
def app_preview(owner: str = Depends(require_user)):
    """Exactly what a recruiter would get, but works before publishing."""
    return _public_payload(owner, get_user(owner).get("username") or "")


@app.get("/api/app/defaults")
def app_defaults(_: str = Depends(require_user)):
    return templates()


_IMAGE_SIGNATURES = {b"\x89PNG\r\n\x1a\n": "image/png", b"\xff\xd8\xff": "image/jpeg", b"RIFF": "image/webp"}


@app.post("/api/app/media")
async def upload_media(request: Request, owner: str = Depends(require_user)):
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
    if get_db().media.count_documents({"owner_id": owner}) >= config.MAX_MEDIA_PER_USER:
        raise HTTPException(409, f"Image limit reached ({config.MAX_MEDIA_PER_USER}).")
    res = get_db().media.insert_one({"owner_id": owner, "data": data, "content_type": ctype,
                                     "size": len(data), "created_at": utcnow()})
    return {"url": f"/api/media/{res.inserted_id}"}


# ── Resume + versions ─────────────────────────────────────────────────────────
@app.get("/api/app/resume")
def app_get_resume(owner: str = Depends(require_user)):
    return links.master(owner).model_dump()


@app.put("/api/app/resume")
def app_put_resume(body: Resume, owner: str = Depends(require_user)):
    # Returns the resume as stored: linked fields read from Profile, `own` recomputed. The editor shows it.
    return {"ok": True, "resume": links.save_master(owner, body).model_dump()}


@app.post("/api/app/resume/tex", response_class=PlainTextResponse)
def app_render_tex(body: Resume, _: str = Depends(require_user)):
    return PlainTextResponse(render_tex(body), media_type="application/x-tex; charset=utf-8")


def _version_out(doc: dict, full: bool = False) -> dict:
    out = {"id": str(doc["_id"]), "title": doc["title"], "company": doc.get("company", ""), "role": doc.get("role", ""),
           "createdAt": iso(doc["created_at"]), "updatedAt": iso(doc.get("updated_at") or doc["created_at"])}
    if full:
        out.update(jobDescription=doc.get("jobDescription", ""), resume=doc["resume"])
    return out


@app.get("/api/app/resume/versions")
def list_versions(owner: str = Depends(require_user)):
    docs = get_db().resume_versions.find({"owner_id": owner}, {"resume": 0, "jobDescription": 0}) \
        .sort("created_at", -1).limit(config.MAX_VERSIONS_PER_USER)
    return [_version_out(d) for d in docs]


@app.post("/api/app/resume/versions")
def create_version(body: ResumeVersionIn, owner: str = Depends(require_user)):
    m = links.master(owner)
    links.resolve_role(body.resume, m, skills=False)
    errors, _ = ai.honesty_check(m, body.resume)
    if errors:  # enforced server-side too, not just by the UI
        raise HTTPException(422, {"message": "This version contains things not in your master resume.", "errors": errors})
    links.sync_role_skills(body.resume, m)
    if get_db().resume_versions.count_documents({"owner_id": owner}) >= config.MAX_VERSIONS_PER_USER:
        raise HTTPException(409, "Version limit reached. Delete old versions first.")
    res = get_db().resume_versions.insert_one({**body.model_dump(), "owner_id": owner, "created_at": utcnow()})
    return {"id": str(res.inserted_id)}


def _find_version(owner: str, vid: str, resolve: bool = True) -> dict:
    doc = get_db().resume_versions.find_one({"_id": _oid(vid, "Version"), "owner_id": owner})
    if not doc:
        raise HTTPException(404, "Version not found.")
    return links.resolve_version_doc(owner, doc) if resolve else doc


@app.get("/api/app/resume/versions/{vid}")
def get_version(vid: str, owner: str = Depends(require_user)):
    doc = _find_version(owner, vid)
    return _version_out(doc, full=True)


@app.put("/api/app/resume/versions/{vid}")
def update_version(vid: str, body: ResumeVersionIn, owner: str = Depends(require_user)):
    doc = _find_version(owner, vid, resolve=False)
    if body.role and body.role not in fit.ROLES:
        raise HTTPException(422, "Unknown role.")
    m = links.master(owner)
    links.resolve_role(body.resume, m, skills=False)   # link, recompute `own`, read other fields from the master
    errors, warnings = ai.honesty_check(m, body.resume)
    if errors:
        raise HTTPException(422, {"message": "This resume contains things not in your master resume.", "errors": errors})
    links.sync_role_skills(body.resume, m)
    get_db().resume_versions.update_one({"_id": doc["_id"], "owner_id": owner},
                                        {"$set": {**body.model_dump(), "updated_at": utcnow()}})
    return {"ok": True, "warnings": warnings, "savedAt": iso(utcnow()), "resume": body.resume.model_dump()}


@app.get("/api/app/roles")
def list_roles(_: str = Depends(require_user)):
    return fit.role_options()


def _readmes(owner: str) -> dict[str, str]:
    return {(d.get("url") or "").lower(): d.get("readme") or ""
            for d in get_db().github_repos.find({"owner_id": owner, "readme": {"$type": "string"}}, {"url": 1, "readme": 1})}


@app.post("/api/app/resume/versions/role")
def create_role_resume(body: RoleResumeIn, owner: str = Depends(require_user)):
    """A child of the master resume for a kind of job: the master, with the projects that fit the role
    picked and ordered, and skills ordered by what the role cares about. Nothing new is invented."""
    if body.role not in fit.ROLES:
        raise HTTPException(422, "Unknown role.")
    db = get_db()
    if db.resume_versions.count_documents({"owner_id": owner}) >= config.MAX_VERSIONS_PER_USER:
        raise HTTPException(409, "Resume limit reached. Delete old ones first.")
    master = links.master(owner).model_dump()
    report = fit.fit(master, master, load_site(owner).content.model_dump(), _readmes(owner), body.role, body.jobDescription)
    ranked = sorted((p for p in report["projects"] if p["onMaster"]), key=lambda p: -p["relevance"])
    keep = [p["key"] for p in ranked if p["relevance"] >= 25][:4] or [p["key"] for p in ranked][:4]
    by_key = {fit._key(p["name"]): p for p in master["projects"]}
    draft = fit.order_skills({**master, "projects": [by_key[k] for k in keep if k in by_key]},
                             fit.target_weights(body.role, body.jobDescription))
    res = db.resume_versions.insert_one({"title": body.title, "company": "", "jobDescription": body.jobDescription,
                                         "role": body.role, "resume": Resume(**draft).model_dump(), "owner_id": owner,
                                         "created_at": utcnow(), "updated_at": utcnow()})
    return {"id": str(res.inserted_id)}


@app.get("/api/app/resume/versions/{vid}/fit")
def version_fit(vid: str, owner: str = Depends(require_user)):
    doc = _find_version(owner, vid)
    if not doc.get("role") and not doc.get("jobDescription", "").strip():
        return {"role": "", "score": 0, "potential": 0, "projects": [], "suggestions": [], "gaps": [], "covered": [], "provable": []}
    return fit.fit(doc["resume"], links.master(owner).model_dump(), load_site(owner).content.model_dump(),
                   _readmes(owner), doc.get("role", ""), doc.get("jobDescription", ""))


@app.post("/api/app/resume/versions/{vid}/sort-skills")
def version_sort_skills(vid: str, owner: str = Depends(require_user)):
    doc = _find_version(owner, vid)
    resume = Resume(**fit.order_skills(doc["resume"], fit.target_weights(doc.get("role", ""), doc.get("jobDescription", "")))).model_dump()
    get_db().resume_versions.update_one({"_id": doc["_id"], "owner_id": owner}, {"$set": {"resume": resume, "updated_at": utcnow()}})
    return {"resume": resume}


@app.post("/api/app/resume/check")
def resume_check(body: ResumeCheckIn, owner: str = Depends(require_user)):
    """Free checks for any resume the user is editing (master or a role resume): rule-based lint, plus
    role fit when a role or job description is given. Nothing is stored; no AI."""
    resume = body.resume.model_dump()
    out: dict = {"lint": coach.lint(resume, body.pages), "fit": None}
    if (body.role and body.role in fit.ROLES) or body.jobDescription.strip():
        out["fit"] = fit.fit(resume, links.master(owner).model_dump(), load_site(owner).content.model_dump(),
                             _readmes(owner), body.role if body.role in fit.ROLES else "", body.jobDescription)
    return out


@app.post("/api/app/ai/review")
def ai_review(body: ResumeCheckIn, owner: str = Depends(require_user)):
    """One LLM call: rewrites for the weakest bullets. Every rewrite passes coach.guard (no new numbers,
    no skills the entry's own evidence doesn't show) or it's dropped. Cached per exact input."""
    provider, key, model = _key_or_400(owner)
    resume = body.resume.model_dump()
    ck = coach.cache_key("review", resume, body.role, body.jobDescription, provider, model)
    hit = get_db().ai_cache.find_one({"owner_id": owner, "key": ck})
    if hit:
        return {**hit["result"], "cached": True}
    rate_limit("ai", owner, 60, 3600, "AI limit: 60 requests an hour.")
    content = load_site(owner).content.model_dump()
    weights = fit.target_weights(body.role if body.role in fit.ROLES else "", body.jobDescription)
    target = {"role": fit.ROLES.get(body.role, {}).get("label", "software engineering"),
              "scans_for": [k for k, _ in sorted(weights.items(), key=lambda kv: -kv[1])[:15]]}
    result = coach.review(provider, key, model, resume, target, coach.evidence_by_item(resume, content, _readmes(owner)),
                          coach.lint(resume, body.pages))
    if not result.get("error"):
        get_db().ai_cache.insert_one({"owner_id": owner, "key": ck, "result": result, "at": utcnow()})
    return {**result, "cached": False}


@app.post("/api/app/ai/assist")
def ai_assist(body: AssistIn, owner: str = Depends(require_user)):
    """The "/" command: rewrite one field. Returns warnings (not a refusal) if the rewrite states
    something the text didn't, because the user asked for this specific change and decides."""
    provider, key, model = _key_or_400(owner)
    rate_limit("ai", owner, 60, 3600, "AI limit: 60 requests an hour.")
    return coach.assist(provider, key, model, body.text, body.instruction.strip(), body.context)


@app.post("/api/app/resume/master/projects")
def add_project_to_master(body: MasterProjectIn, owner: str = Depends(require_user)):
    """The master resume is the dump of everything true. Putting a portfolio project on a role resume
    first puts it here, so role resumes stay strict subsets of the master."""
    project = next((p for p in load_site(owner).content.projects if p.slug == body.slug), None)
    if not project:
        raise HTTPException(404, "Project not found.")
    master = links.master(owner)
    existing = next((p for p in master.projects if p.ref == project.slug), None)
    if existing:
        return {"project": existing.model_dump(), "added": False}
    if len(master.projects) >= 12:
        raise HTTPException(409, "Your master resume already has 12 projects. Remove one there first.")
    rp = project_to_resume(project)
    rp.ref = project.slug
    master.projects.append(rp)
    save_resume(owner, master)
    return {"project": rp.model_dump(), "added": True}


@app.delete("/api/app/resume/versions/{vid}")
def delete_version(vid: str, owner: str = Depends(require_user)):
    doc = _find_version(owner, vid)
    get_db().resume_versions.delete_one({"_id": doc["_id"], "owner_id": owner})
    get_db().share_links.update_many({"owner_id": owner, "version_id": doc["_id"]}, {"$set": {"revoked": True}})
    return {"ok": True}


# ── Tracked share links ───────────────────────────────────────────────────────
def _link_out(d: dict, titles: dict) -> dict:
    vid = str(d["version_id"]) if d.get("version_id") else ""
    return {"token": d["_id"], "label": d["label"], "versionId": vid, "versionTitle": titles.get(vid, "Master resume"),
            "views": d.get("views", 0), "lastViewAt": iso(d.get("last_view_at")), "createdAt": iso(d["created_at"]),
            "revoked": bool(d.get("revoked")), "showPhone": bool(d.get("show_phone"))}


@app.get("/api/app/links")
def list_links(owner: str = Depends(require_user)):
    db = get_db()
    titles = {str(v["_id"]): v["title"] for v in db.resume_versions.find({"owner_id": owner}, {"title": 1})}
    return [_link_out(d, titles) for d in db.share_links.find({"owner_id": owner}).sort("created_at", -1).limit(200)]


@app.post("/api/app/links")
def create_link(body: ShareLinkIn, owner: str = Depends(require_user)):
    db = get_db()
    if db.share_links.count_documents({"owner_id": owner}) >= config.MAX_LINKS_PER_USER:
        raise HTTPException(409, "Link limit reached. Delete old links first.")
    version_id = _find_version(owner, body.versionId)["_id"] if body.versionId else None
    token = random_token(9)
    db.share_links.insert_one({"_id": token, "owner_id": owner, "label": body.label.strip(), "version_id": version_id,
                               "show_phone": body.showPhone, "views": 0, "created_at": utcnow()})
    titles = {str(version_id): _find_version(owner, body.versionId)["title"]} if version_id else {}
    return _link_out(db.share_links.find_one({"_id": token}), titles)


@app.get("/api/app/links/{token}/views")
def link_views(token: str, owner: str = Depends(require_user)):
    if not get_db().share_links.find_one({"_id": token, "owner_id": owner}):
        raise HTTPException(404, "Link not found.")
    views = get_db().link_views.find({"token": token}).sort("at", -1).limit(100)
    return [{"at": iso(v["at"]), "bot": v.get("bot", False), "referrer": v.get("referrer", ""),
             "mobile": v.get("mobile", False)} for v in views]


@app.delete("/api/app/links/{token}")
def delete_link(token: str, owner: str = Depends(require_user)):
    res = get_db().share_links.delete_one({"_id": token, "owner_id": owner})
    if not res.deleted_count:
        raise HTTPException(404, "Link not found.")
    get_db().link_views.delete_many({"token": token})
    return {"ok": True}


# ── Imports: resume PDF, LinkedIn export ──────────────────────────────────────
async def _upload(request: Request, kind: str) -> bytes:
    data = await request.body()
    if not data:
        raise HTTPException(400, "Empty upload.")
    if len(data) > config.MAX_IMPORT_BYTES:
        raise HTTPException(413, f"{kind} is too large (max 4 MB).")
    return data


@app.post("/api/app/import/resume-pdf")
async def import_resume_pdf(request: Request, owner: str = Depends(require_user)):
    rate_limit("import", owner, 30, 3600, "Too many imports this hour.")
    data = await _upload(request, "PDF")
    try:
        return parse_resume_pdf(data)
    except ValueError as e:
        raise HTTPException(400, str(e))
    except Exception:  # noqa: BLE001 — malformed PDFs raise all sorts of things
        raise HTTPException(400, "Couldn't read that PDF. Try exporting it again from Word/Docs/Overleaf.")


@app.post("/api/app/import/linkedin")
async def import_linkedin(request: Request, owner: str = Depends(require_user)):
    rate_limit("import", owner, 30, 3600, "Too many imports this hour.")
    data = await _upload(request, "ZIP")
    try:
        return parse_linkedin_zip(data)
    except ValueError as e:
        raise HTTPException(400, str(e))


@app.post("/api/app/import/apply")
def apply_import(body: ApplyImportIn, owner: str = Depends(require_user)):
    current = links.master(owner)
    new = body.resume if body.mode == "replace" or not (current.experience or current.projects) \
        else merge_resume(current, body.resume)
    if not new.header.name and current.header.name:
        new.header.name = current.header.name
    save_resume(owner, new)
    if body.alsoProfile:
        site = load_site(owner)
        site.content = resume_into_content(site.content, new)
        save_site(owner, site)
    return {"ok": True, "resume": new.model_dump()}


# ── GitHub ────────────────────────────────────────────────────────────────────
def _gh_client(owner: str) -> tuple[gh.GitHubClient, str]:
    user = get_user(owner)
    info = user.get("github") or {}
    token = decrypt_secret(info["token_enc"]) if info.get("token_enc") else ""
    return gh.GitHubClient(token), info.get("login", "")


@app.post("/api/app/github/repos")
def github_repos(body: GitHubListIn, owner: str = Depends(require_user)):
    client, login = _gh_client(owner)
    username = body.username or login
    if not username:
        raise HTTPException(400, "Enter your GitHub username or connect GitHub.")
    rate_limit("gh_list", owner, 30, 3600, "Too many GitHub lookups this hour.")
    repos = gh.list_repos(client, username, login)
    db = get_db()
    update: dict = {"github.username": username}
    try:
        snap = gh.profile_snapshot(client, username, repos)
        if snap:
            update["github.profile"] = {**snap, "updatedAt": iso(utcnow())}
    except HTTPException:
        pass   # the profile is a nice-to-have; the repo list still works
    db.users.update_one({"_id": ObjectId(owner)}, {"$set": update})
    for r in repos:   # remembered so import can skip GET /repos/{name}
        db.github_repos.update_one({"owner_id": owner, "full_name": r["fullName"]},
                                   {"$set": {"owner_id": owner, "full_name": r["fullName"], "listing": r, "listed_at": utcnow()}},
                                   upsert=True)
    imported = {p.repo.lower() for p in load_site(owner).content.projects if p.repo}
    for r in repos:
        r["imported"] = r["url"].lower() in imported
    return {"username": username, "repos": repos, "authenticated": bool(client.token), **_quota(client)}


def _quota(client: gh.GitHubClient) -> dict:
    return {"remaining": client.remaining,
            "resetAt": iso(datetime.fromtimestamp(client.reset_at, timezone.utc).replace(tzinfo=None)) if client.reset_at else ""}


DETAILS_FRESH = timedelta(hours=6)


def _details(owner: str, client: gh.GitHubClient, full: str, username: str, force: bool = False) -> dict:
    """Repo details from our cache when fresh (0 requests), else from GitHub (3 requests with a listing, 4 without)."""
    doc = get_db().github_repos.find_one({"owner_id": owner, "full_name": full}) or {}
    if not force and doc.get("readme") is not None and doc.get("synced_at") and utcnow() - doc["synced_at"] < DETAILS_FRESH \
            and doc.get("login") == username.lower():
        return {k: doc[k] for k in ("fullName", "name", "description", "url", "homepage", "stars", "pushedAt", "topics",
                                     "readme", "languages", "commits", "commitsCapped", "commitMessages", "commitsUrl")}
    d = gh.repo_details(client, full, username, known=doc.get("listing"))
    get_db().github_repos.update_one({"owner_id": owner, "full_name": full},
                                     {"$set": {**d, "owner_id": owner, "full_name": full, "login": username.lower(),
                                               "synced_at": utcnow()}}, upsert=True)
    return d


@app.post("/api/app/github/import")
def github_import(body: GitHubImportIn, owner: str = Depends(require_user)):
    client, login = _gh_client(owner)
    username = body.username or login or (get_user(owner).get("github") or {}).get("username", "")
    if not username:
        raise HTTPException(400, "Enter your GitHub username first.")
    site = load_site(owner)
    projects = site.content.projects
    by_repo = {p.repo.lower(): p for p in projects if p.repo}
    squash = lambda t: re.sub(r"[^a-z0-9]", "", project_key(t))  # noqa: E731 — "BOSSman — …" == "bossman"
    by_name = {squash(p.title): p for p in projects}
    taken = {p.slug for p in projects}
    added, updated, skipped = [], [], []
    stopped = ""
    for i, full in enumerate(body.repos):
        if not client.can_afford(4):
            stopped = "rate"
        else:
            try:
                d = _details(owner, client, full, username)
            except HTTPException as e:
                if e.status_code == 429:
                    stopped = "rate"
                else:
                    skipped.append({"repo": full, "reason": str(e.detail)})
                    continue
        if stopped:   # keep what we already have; say exactly which repos are left
            skipped += [{"repo": r, "reason": "GitHub rate limit"} for r in body.repos[i:]]
            break
        f = gh.repo_to_project_fields(d)
        f["signals"]["syncedAt"] = iso(utcnow())
        existing = by_repo.get(d["url"].lower()) or by_name.get(squash(d["name"]))
        if existing:   # refresh evidence only; never overwrite what the user wrote
            if not existing.repo or "your-handle" in existing.repo.lower():
                existing.repo = d["url"]
            existing.source = "github"
            existing.signals = Signals(**f["signals"])
            have = {e.href for e in existing.evidence}
            existing.evidence += [Link(**e) for e in f["evidence"] if e["href"] not in have][: 10 - len(existing.evidence)]
            updated.append(existing.slug)
            continue
        if len(projects) >= 30:
            break
        slug = slugify(f["title"], taken)
        taken.add(slug)
        p = Project(slug=slug, featured=False, category=body.category, **{k: v for k, v in f.items() if k not in ("signals", "evidence")},
                    evidence=[Link(**e) for e in f["evidence"]], signals=Signals(**f["signals"]))
        projects.append(p)
        added.append(slug)
    if body.category and body.category not in site.content.categories and len(site.content.categories) < 20:
        site.content.categories.append(body.category)
    save_site(owner, site)
    result = agent.run_checks(owner)
    return {"added": added, "updated": updated, "skipped": skipped, "stopped": stopped,
            "suggestions": result["created"], **_quota(client)}


def sync_github(owner: str, limit: int = 15) -> int:
    """Refresh signals of GitHub-sourced projects (commits/stars/languages)."""
    client, login = _gh_client(owner)
    username = login or (get_user(owner).get("github") or {}).get("username", "")
    if not username:
        return 0
    site = load_site(owner)
    n = 0
    for p in [p for p in site.content.projects if p.source == "github" and p.repo][:limit]:
        full = "/".join(urlparse(p.repo).path.strip("/").split("/")[:2])
        if not client.can_afford(4):
            break
        try:
            d = _details(owner, client, full, username, force=True)   # re-sync means "ask GitHub again"
        except HTTPException:
            continue
        f = gh.repo_to_project_fields(d)
        p.signals = Signals(**{**f["signals"], "syncedAt": iso(utcnow())})
        n += 1
    save_site(owner, site)
    if client.can_afford(3):
        try:
            snap = gh.profile_snapshot(client, username, gh.list_repos(client, username, login))
            if snap:
                get_db().users.update_one({"_id": ObjectId(owner)}, {"$set": {"github.profile": {**snap, "updatedAt": iso(utcnow())}}})
        except HTTPException:
            pass
    return n


@app.post("/api/app/github/sync")
def github_sync(owner: str = Depends(require_user)):
    rate_limit("gh_sync", owner, 6, 3600, "You can re-sync 6 times an hour.")
    n = sync_github(owner)
    return {"synced": n, **agent.run_checks(owner)}


@app.get("/api/app/github/connect")
def github_connect(request: Request, owner: str = Depends(require_user)):
    if not (config.GITHUB_CLIENT_ID and config.GITHUB_CLIENT_SECRET):
        raise HTTPException(404, "GitHub OAuth is not configured; import by username instead.")
    state = secrets.token_urlsafe(24)
    # The callback arrives from github.com, where our SameSite=Strict session cookie isn't sent,
    # so the state itself remembers who started the flow (and the Lax cookie proves it's the same browser).
    get_db().oauth_states.insert_one({"_id": state, "owner_id": owner, "expires_at": utcnow() + timedelta(minutes=10)})
    base = config.PUBLIC_URL or str(request.base_url).rstrip("/")
    params = {"client_id": config.GITHUB_CLIENT_ID, "redirect_uri": f"{base}/api/auth/github/callback",
              "scope": "read:user", "state": state, "allow_signup": "false"}
    resp = RedirectResponse("https://github.com/login/oauth/authorize?" + urlencode(params), status_code=302)
    resp.set_cookie(config.OAUTH_COOKIE, "gh:" + state, max_age=600, httponly=True, secure=config.IS_PRODUCTION,
                    samesite="lax", path="/api/auth")
    return resp


def github_exchange(code: str) -> tuple[str, str]:
    """code -> (access_token, login). Split out so tests can mock it."""
    tok = httpx.post("https://github.com/login/oauth/access_token", timeout=15, headers={"accept": "application/json"},
                     data={"client_id": config.GITHUB_CLIENT_ID, "client_secret": config.GITHUB_CLIENT_SECRET, "code": code})
    token = tok.json().get("access_token", "") if tok.status_code == 200 else ""
    if not token:
        raise HTTPException(400, "GitHub connection failed.")
    me = httpx.get("https://api.github.com/user", timeout=15, headers={"authorization": f"Bearer {token}"})
    if me.status_code != 200:
        raise HTTPException(400, "GitHub connection failed.")
    return token, me.json()["login"]


@app.get("/api/auth/github/callback")
def github_callback(request: Request, code: str = "", state: str = ""):
    cookie = request.cookies.get(config.OAUTH_COOKIE, "")
    doc = get_db().oauth_states.find_one_and_delete({"_id": state}) if state else None
    if not code or not doc or doc["expires_at"] < utcnow() or not secrets.compare_digest(cookie, "gh:" + state):
        return RedirectResponse("/app/imports?github=error", status_code=302)
    token, login = github_exchange(code)
    get_db().users.update_one({"_id": ObjectId(doc["owner_id"])},
                              {"$set": {"github": {"login": login, "username": login, "token_enc": encrypt_secret(token),
                                                   "connected_at": utcnow()}}})
    resp = RedirectResponse("/app/imports?github=connected", status_code=302)
    resp.delete_cookie(config.OAUTH_COOKIE, path="/api/auth")
    return resp


@app.delete("/api/app/github")
def github_disconnect(owner: str = Depends(require_user)):
    get_db().users.update_one({"_id": ObjectId(owner)}, {"$unset": {"github.token_enc": "", "github.login": ""}})
    return {"ok": True}


# ── Job match ─────────────────────────────────────────────────────────────────
@app.post("/api/app/match")
def job_match(body: MatchIn, owner: str = Depends(require_user)):
    resume = _find_version(owner, body.versionId)["resume"] if body.versionId else links.master(owner).model_dump()
    return match(body.jobDescription, resume, load_site(owner).content.model_dump())


# ── Agent inbox ───────────────────────────────────────────────────────────────
@app.get("/api/app/inbox")
def inbox(status: str = "open", owner: str = Depends(require_user)):
    agent.resolve_stale(owner)
    q = {"owner_id": owner} if status == "all" else {"owner_id": owner, "status": status}
    return [agent.notification_out(d) for d in get_db().notifications.find(q).sort("created_at", -1).limit(100)]


@app.post("/api/app/inbox/run")
def inbox_run(owner: str = Depends(require_user)):
    rate_limit("agent_run", owner, 30, 3600, "Too many checks this hour.")
    return agent.run_checks(owner)


def _open_notification(owner: str, nid: str) -> dict:
    doc = get_db().notifications.find_one({"_id": _oid(nid, "Suggestion"), "owner_id": owner})
    if not doc:
        raise HTTPException(404, "Suggestion not found.")
    if doc["status"] != "open":
        raise HTTPException(409, "Already handled.")
    return doc


@app.post("/api/app/inbox/{nid}/accept")
def inbox_accept(nid: str, owner: str = Depends(require_user)):
    doc = _open_notification(owner, nid)
    try:
        resume = agent.apply(owner, doc)
    except ValueError as e:
        raise HTTPException(409, str(e))
    get_db().notifications.update_one({"_id": doc["_id"]}, {"$set": {"status": "accepted", "handled_at": utcnow()}})
    return {"ok": True, "resume": resume.model_dump()}


@app.post("/api/app/inbox/{nid}/dismiss")
def inbox_dismiss(nid: str, owner: str = Depends(require_user)):
    doc = _open_notification(owner, nid)
    get_db().notifications.update_one({"_id": doc["_id"]}, {"$set": {"status": "dismissed", "handled_at": utcnow()}})
    return {"ok": True}


# ── AI (bring your own key) ───────────────────────────────────────────────────
def _ai_doc(owner: str) -> dict:
    return get_db().ai_settings.find_one({"owner_id": owner}) or {}


@app.get("/api/app/ai/settings")
def get_ai_settings(owner: str = Depends(require_user)):
    d = _ai_doc(owner)
    return {"provider": d.get("provider", "anthropic"), "model": d.get("model", ""), "defaultModels": ai.DEFAULT_MODELS,
            "hasKey": bool(d.get("key_enc")), "keyHint": d.get("key_hint", ""),
            "storageAvailable": bool(config.APP_SECRET)}


@app.put("/api/app/ai/settings")
def put_ai_settings(body: AISettingsIn, owner: str = Depends(require_user)):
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


@app.post("/api/app/ai/test")
def test_ai(owner: str = Depends(require_user)):
    provider, key, model = _key_or_400(owner)
    return {"ok": True, "reply": ai.test_key(provider, key, model), "model": model or ai.DEFAULT_MODELS[provider]}


@app.post("/api/app/ai/tailor")
def tailor(body: TailorIn, owner: str = Depends(require_user)):
    provider, key, model = _key_or_400(owner)
    rate_limit("ai", owner, 60, 3600, "AI limit: 60 requests an hour.")
    return ai.tailor(provider, key, model, links.master(owner), body.jobDescription, body.instructions,
                     body.draft, [t.model_dump() for t in body.history])


@app.post("/api/app/ai/draft-bullets")
def draft_bullets(body: DraftBulletsIn, owner: str = Depends(require_user)):
    provider, key, model = _key_or_400(owner)
    rate_limit("ai", owner, 60, 3600, "AI limit: 60 requests an hour.")
    p = next((x for x in load_site(owner).content.projects if x.slug == body.slug), None)
    if not p:
        raise HTTPException(404, "Project not found.")
    cache = get_db().github_repos.find_one({"owner_id": owner, "url": p.repo}) if p.repo else None
    readme = (cache or {}).get("readme", "")
    if not readme:
        readme = "\n".join([p.title, p.tagline, *p.highlights, "Stack: " + ", ".join(p.stack)])
    return {"bullets": ai.draft_bullets(provider, key, model, readme, (cache or {}).get("commitMessages", []), p.title)}


# ── Cron ──────────────────────────────────────────────────────────────────────
@app.get("/api/cron/sync")
def cron_sync(request: Request):
    if not config.CRON_SECRET or not secrets.compare_digest(request.headers.get("authorization", ""),
                                                            f"Bearer {config.CRON_SECRET}"):
        raise HTTPException(401, "Unauthorized.")
    users = get_db().users.find({"github.username": {"$type": "string"}}, {"_id": 1}) \
        .sort("last_cron_at", 1).limit(20)   # oldest first, a few per run, so one run stays short
    done = 0
    for u in users:
        owner = str(u["_id"])
        try:
            sync_github(owner, limit=8)
            agent.run_checks(owner)
            done += 1
        except HTTPException:
            pass
        get_db().users.update_one({"_id": u["_id"]}, {"$set": {"last_cron_at": utcnow()}})
    return {"users": done}


_ = (norm, project_key)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("backend.main:app", host=config.API_HOST, port=config.API_PORT, reload=not config.IS_PRODUCTION)
