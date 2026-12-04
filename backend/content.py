"""Per-user content and resume storage, blank templates, and the merge rules imports use."""
import json
import re
import unicodedata
from functools import lru_cache

from .db import get_db, utcnow
from .schemas import (Experience, Link, PortfolioContent, Project, Resume, ResumeExperience, ResumeProject,
                      ResumeSkills, SiteSettings, SkillGroup)
from . import config


@lru_cache(maxsize=1)
def _sample_content() -> dict:
    return json.loads((config.SHARED_DIR / "portfolio.json").read_text("utf-8"))


@lru_cache(maxsize=1)
def _sample_resume() -> dict:
    return json.loads((config.SHARED_DIR / "resume.json").read_text("utf-8"))


def _blank(value):
    """Same shape, no data: strings emptied, lists emptied, numbers zeroed. Booleans keep their default."""
    if isinstance(value, dict):
        return {k: _blank(v) for k, v in value.items()}
    if isinstance(value, list):
        return []
    if isinstance(value, str):
        return ""
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return 0
    return value


def blank_content(name: str = "") -> PortfolioContent:
    c = _blank(_sample_content())
    c["person"]["name"] = name
    c["meta"]["siteTitle"] = name
    c["meta"]["brand"] = name.split(" ")[0] if name else ""
    return PortfolioContent.model_validate(c)


def blank_resume(name: str = "", email: str = "") -> Resume:
    r = _blank(_sample_resume())
    r["header"]["name"], r["header"]["email"] = name, email
    r["sectionOrder"] = ["education", "experience", "projects", "skills"]
    return Resume.model_validate(r)


def templates() -> dict:
    """One sample item per list, blanked: the editor clones these when you click "+ Add"."""
    def first_items(value):
        if isinstance(value, dict):
            return {k: first_items(v) for k, v in value.items()}
        if isinstance(value, list):
            return [first_items(value[0])] if value and isinstance(value[0], (dict, list)) else []
        return value
    return {"content": _blank_keep_lists(first_items(_sample_content())),
            "resume": _blank_keep_lists(first_items(_sample_resume()))}


def _blank_keep_lists(value):
    if isinstance(value, dict):
        return {k: _blank_keep_lists(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_blank_keep_lists(v) for v in value]
    return _blank(value)


# ── Load / save ───────────────────────────────────────────────────────────────
def load_site(owner: str) -> SiteSettings:
    doc = get_db().sites.find_one({"owner_id": owner})
    if not doc:
        user = _user(owner)
        return SiteSettings(content=blank_content(user.get("name", "")))
    data = {k: doc[k] for k in ("content", "theme", "allowThemeSwitch", "published") if k in doc}
    if data.get("theme") == "jidou":
        data["theme"] = "notes"
    return SiteSettings.model_validate(data)


def save_site(owner: str, site: SiteSettings) -> None:
    get_db().sites.update_one({"owner_id": owner}, {"$set": {**site.model_dump(), "updated_at": utcnow()}},
                              upsert=True)


def load_resume(owner: str) -> Resume:
    doc = get_db().resumes.find_one({"owner_id": owner})
    if doc:
        return Resume.model_validate(doc["resume"])
    user = _user(owner)
    return blank_resume(user.get("name", ""), user.get("email", ""))


def save_resume(owner: str, resume: Resume) -> None:
    get_db().resumes.update_one({"owner_id": owner}, {"$set": {"resume": resume.model_dump(), "updated_at": utcnow()}},
                                upsert=True)


def _user(owner: str) -> dict:
    from bson import ObjectId
    try:
        return get_db().users.find_one({"_id": ObjectId(owner)}) or {}
    except Exception:  # noqa: BLE001 — non-ObjectId owner ids (tests, legacy "owner")
        return {}


# ── Helpers ───────────────────────────────────────────────────────────────────
def slugify(text: str, taken: set[str] | None = None) -> str:
    s = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")[:50] or "project"
    taken = taken or set()
    base, i = s, 2
    while s in taken:
        s = f"{base}-{i}"[:60]
        i += 1
    return s


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", s.replace("**", "")).strip().lower()


def project_key(name: str) -> str:
    """'BOSSman — Self-Healing ...' and 'BOSSman' are the same project."""
    return norm(re.split(r"\s+[—–-]\s+|\s*\|\s*", name)[0])


# ── Merge rules: imports never overwrite what the user typed; they only fill gaps ──
def merge_resume(base: Resume, incoming: Resume) -> Resume:
    out = base.model_copy(deep=True)
    for field in ("name", "tagline", "phone", "email", "location"):
        if not getattr(out.header, field) and getattr(incoming.header, field):
            setattr(out.header, field, getattr(incoming.header, field))
    have_links = {norm(link.url) for link in out.header.links}
    for link in incoming.header.links:
        if link.url and norm(link.url) not in have_links and len(out.header.links) < 6:
            out.header.links.append(link)
    have = {norm(e.school) for e in out.education}
    out.education += [e for e in incoming.education if norm(e.school) not in have][: 6 - len(out.education)]
    have = {(norm(e.company), norm(e.role)) for e in out.experience}
    out.experience += [e for e in incoming.experience if (norm(e.company), norm(e.role)) not in have][: 12 - len(out.experience)]
    have = {project_key(p.name) for p in out.projects}
    out.projects += [p for p in incoming.projects if project_key(p.name) not in have][: 12 - len(out.projects)]
    for g in incoming.skills:
        target = next((x for x in out.skills if norm(x.label) == norm(g.label)), None)
        if target is None:
            if len(out.skills) < 10:
                out.skills.append(g.model_copy(deep=True))
            continue
        existing = {norm(i) for i in target.items}
        target.items += [i for i in g.items if norm(i) not in existing][: 40 - len(target.items)]
    return out


def resume_into_content(content: PortfolioContent, resume: Resume) -> PortfolioContent:
    """Fill the public profile from a resume (used after imports). Fills gaps only."""
    c = content.model_copy(deep=True)
    h = resume.header
    p = c.person
    if not p.name:
        p.name = h.name
    if not c.meta.siteTitle:
        c.meta.siteTitle = h.name
    if not c.meta.brand and h.name:
        c.meta.brand = h.name.split(" ")[0]
    if not p.email:
        p.email = h.email
    if not p.location:
        p.location = h.location
    if not p.headline:
        p.headline = h.tagline.split("·")[0].strip()[:160]
    if not p.focus and "·" in h.tagline:
        p.focus = [x.strip() for x in h.tagline.split("·") if x.strip()][:6]
    have_links = {norm(x.href) for x in p.links}
    for link in h.links:
        if link.url and norm(link.url) not in have_links and len(p.links) < 12:
            p.links.append(Link(label=link.label, href=link.url))
    have = {(norm(e.company), norm(e.role)) for e in c.experience}
    for e in resume.experience:
        if (norm(e.company), norm(e.role)) not in have and len(c.experience) < 20:
            c.experience.append(Experience(company=e.company, role=e.role, location=e.location, start=e.start,
                                           end=e.end, highlights=e.bullets[:12]))
    taken = {x.slug for x in c.projects}
    have = {project_key(x.title) for x in c.projects}
    for rp in resume.projects:
        if project_key(rp.name) in have or len(c.projects) >= 30:
            continue
        title, _, tagline = rp.name.partition(" — ")
        slug = slugify(title, taken)
        taken.add(slug)
        c.projects.append(Project(slug=slug, title=title.strip(), tagline=tagline.strip(),
                                  stack=[s.strip() for s in rp.stack.split(",") if s.strip()][:20],
                                  highlights=rp.bullets[:10], repo=rp.link, source="import"))
    for g in resume.skills:
        target = next((x for x in c.skills if norm(x.label) == norm(g.label)), None)
        if target is None and len(c.skills) < 12:
            c.skills.append(SkillGroup(label=g.label, items=list(g.items)))
        elif target is not None:
            existing = {norm(i) for i in target.items}
            target.items += [i for i in g.items if norm(i) not in existing][: 40 - len(target.items)]
    if not c.education:
        from .schemas import Education
        c.education = [Education(school=e.school, location=e.location, degree=e.degree, detail=e.detail, end=e.end)
                       for e in resume.education][:6]
    return c


def project_to_resume(p: Project) -> ResumeProject:
    name = f"{p.title} — {p.tagline}" if p.tagline else p.title
    return ResumeProject(name=name[:160], stack=", ".join(p.stack[:6])[:200], link=p.repo or p.live,
                         bullets=[h for h in p.highlights[:3]])


__all__ = ["ResumeExperience", "ResumeSkills"]
