"""Resume entries are linked to where they came from, so editing a fact once updates every resume.

The chain is Profile -> master resume -> role resumes. Each linked entry stores:
  ref  which entry above it this one follows (a Profile project slug, experience/education id,
       or "m:<id>" for something that only exists on the master)
  own  the fields you changed on THIS resume. Those keep your wording; every other field is read from
       the layer above every time the resume is loaded.

So nothing is copied and then forgotten: a field either follows its source or is explicitly yours.
`own` is recomputed on save: a field that matches its source again stops being "yours" and follows.
"""
import secrets

from .content import load_resume, load_site, norm, project_to_resume, save_resume, save_site
from .db import get_db, utcnow
from .schemas import (Education, Experience, Resume, ResumeEducation, ResumeExperience, ResumeHeader, ResumeProject,
                      SiteSettings)

SECTIONS = ("projects", "experience", "education")
FIELDS = {
    "projects": ("name", "stack", "link", "bullets"),
    "experience": ("company", "role", "location", "start", "end", "bullets"),
    # Profile education has no start date, so on the master `start` is always the resume's own.
    "education": ("school", "location", "degree", "detail", "end"),
}
ROLE_FIELDS = {**FIELDS, "education": ("school", "location", "degree", "detail", "start", "end")}
HEADER_FROM_PROFILE = ("name", "email", "phone", "location")
HEADER_FROM_MASTER = ("name", "tagline", "phone", "email", "location", "links")


def new_id() -> str:
    return secrets.token_hex(4)


# ── Profile ids ───────────────────────────────────────────────────────────────
def ensure_profile_ids(site: SiteSettings, stored: SiteSettings | None = None) -> bool:
    """Experience and education need a stable id to be linked. A blank id reuses the stored entry's id when
    it's clearly the same entry (same company+role / school), so ids don't churn between saves."""
    changed = False
    old_exp = {(norm(e.company), norm(e.role)): e.id for e in (stored.content.experience if stored else []) if e.id}
    old_edu = {norm(e.school): e.id for e in (stored.content.education if stored else []) if e.id}
    seen: set[str] = set()
    for e in site.content.experience:
        if not e.id or e.id in seen:
            e.id = old_exp.get((norm(e.company), norm(e.role))) or new_id()
            if e.id in seen:
                e.id = new_id()
            changed = True
        seen.add(e.id)
    seen = set()
    for s in site.content.education:
        if not s.id or s.id in seen:
            s.id = old_edu.get(norm(s.school)) or new_id()
            if s.id in seen:
                s.id = new_id()
            changed = True
        seen.add(s.id)
    return changed


def experience_to_resume(e: Experience) -> ResumeExperience:
    return ResumeExperience(company=e.company, role=e.role, location=e.location, start=e.start, end=e.end,
                            bullets=e.highlights[:4], ref=e.id)


def education_to_resume(e: Education) -> ResumeEducation:
    return ResumeEducation(school=e.school, location=e.location, degree=e.degree, detail=e.detail, end=e.end, ref=e.id)


def profile_parents(site: SiteSettings) -> dict[str, dict]:
    c = site.content
    projects = {}
    for p in c.projects:
        rp = project_to_resume(p)
        rp.ref = p.slug
        projects[p.slug] = rp
    return {"projects": projects,
            "experience": {e.id: experience_to_resume(e) for e in c.experience if e.id},
            "education": {e.id: education_to_resume(e) for e in c.education if e.id}}


def master_parents(master: Resume) -> dict[str, dict]:
    return {s: {e.ref: e for e in getattr(master, s) if e.ref} for s in SECTIONS}


# ── Matching an unlinked entry to its source ──────────────────────────────────
def _key(section: str, e) -> tuple:
    if section == "projects":
        return (" ".join(e.name.split(" — ")[0].lower().split()),)
    if section == "experience":
        return (norm(e.company), norm(e.role))
    return (norm(e.school),)


def _match(section: str, e, parents: dict, claimed: set[str]):
    free = {r: p for r, p in parents.items() if r not in claimed}
    k = _key(section, e)
    hit = [r for r, p in free.items() if _key(section, p) == k]
    if not hit and section == "experience":   # same company, role reworded: only if it's the only one there
        hit = [r for r, p in free.items() if norm(p.company) == k[0]]
        hit = hit if len(hit) == 1 else []
    return hit[0] if hit else None


# ── Resolve ───────────────────────────────────────────────────────────────────
def resolve(resume: Resume, parents: dict[str, dict], fields: dict[str, tuple], *, standalone_prefix: str = "",
            first_link_own=None) -> bool:
    """Overlay every non-owned field from its parent. Links unlinked entries by key. Returns True if anything
    changed. `first_link_own(section, entry, parent)` decides `own` for an entry linked for the first time."""
    changed = False
    for s in SECTIONS:
        entries = getattr(resume, s)
        par = parents[s]
        claimed = {e.ref for e in entries if e.ref in par}
        for e in entries:
            src = par.get(e.ref) if e.ref else None
            if src is None:
                hit = _match(s, e, par, claimed)
                if hit is None:
                    if not e.ref and standalone_prefix:
                        e.ref, changed = f"{standalone_prefix}{new_id()}", True
                    continue
                src = par[hit]
                e.ref = hit
                claimed.add(hit)
                e.own = first_link_own(s, e, src) if first_link_own else [f for f in fields[s] if getattr(e, f) != getattr(src, f)]
                changed = True
            for f in fields[s]:
                if f not in e.own and getattr(e, f) != getattr(src, f):
                    setattr(e, f, _copy(getattr(src, f)))
                    changed = True
            own = [f for f in dict.fromkeys(e.own) if f in fields[s] and getattr(e, f) != getattr(src, f)]
            if own != e.own:
                e.own, changed = own, True
    return changed


def resolve_header(h: ResumeHeader, src: dict, fields: tuple) -> bool:
    """Header fields follow their source when the source has a value (an empty Profile phone means
    "not public", not "no phone")."""
    changed = False
    for f in fields:
        v = src.get(f)
        if f in h.own or v in ("", None, []):
            continue
        if getattr(h, f) != v:
            setattr(h, f, _copy(v)); changed = True
    own = [f for f in dict.fromkeys(h.own) if f in fields and src.get(f) not in ("", None, []) and getattr(h, f) != src.get(f)]
    if own != h.own:
        h.own, changed = own, True
    return changed


def _copy(v):
    return v.model_copy(deep=True) if hasattr(v, "model_copy") else (list(v) if isinstance(v, list) else v)


def _profile_header(site: SiteSettings) -> dict:
    p = site.content.person
    return {"name": p.name, "email": p.email, "phone": p.phone, "location": p.location}


def _master_header(master: Resume) -> dict:
    return {f: getattr(master.header, f) for f in HEADER_FROM_MASTER}


def _master_first_link(section, e, src) -> list[str]:
    """Linking an old master entry for the first time: facts (dates, links, titles) follow Profile, because
    Profile is where facts get edited. Bullets that differ are kept as yours: they may be resume wording."""
    return ["bullets"] if section != "education" and e.bullets and e.bullets != src.bullets else []


def resolve_role(resume: Resume, master: Resume, *, skills: bool = True) -> bool:
    """skills=False when saving: the honesty check must see an invented skill (and reject it) before the
    sync would quietly drop it."""
    changed = resolve(resume, master_parents(master), ROLE_FIELDS)
    changed |= resolve_header(resume.header, _master_header(master), HEADER_FROM_MASTER)
    if skills:
        changed |= sync_role_skills(resume, master)
    return changed


def sync_role_skills(role: Resume, master: Resume) -> bool:
    """A role resume's skills are the master's, in the role's order. New master skills appear at the end of
    their group; skills removed from the master disappear."""
    m = {norm(g.label): g for g in master.skills}
    out, seen_groups = [], set()
    for g in role.skills:
        mg = m.get(norm(g.label))
        if not mg:
            continue
        seen_groups.add(norm(g.label))
        have = {norm(i): i for i in mg.items}
        items = [have[norm(i)] for i in g.items if norm(i) in have]
        items += [i for i in mg.items if norm(i) not in {norm(x) for x in items}]
        out.append(g.model_copy(update={"label": mg.label, "items": items}))
    out += [g.model_copy(deep=True) for g in master.skills if norm(g.label) not in seen_groups]
    if [x.model_dump() for x in out] != [x.model_dump() for x in role.skills]:
        role.skills = out
        return True
    return False


# ── Load / save with linking ──────────────────────────────────────────────────
def load_site_linked(owner: str) -> SiteSettings:
    site = load_site(owner)
    if ensure_profile_ids(site):
        save_site(owner, site)
    return site


def master(owner: str) -> Resume:
    """The master resume with every linked field read from Profile. Old data is linked on first load."""
    site = load_site_linked(owner)
    raw = load_resume(owner)
    m = raw.model_copy(deep=True)
    unlinked = any(not e.ref for s in SECTIONS for e in getattr(m, s))
    changed = resolve(m, profile_parents(site), FIELDS, standalone_prefix="m:", first_link_own=_master_first_link)
    changed |= resolve_header(m.header, _profile_header(site), HEADER_FROM_PROFILE)
    if unlinked:
        _link_old_role_resumes(owner, raw, m)
    if changed:
        save_resume(owner, m)
    return m


def save_master(owner: str, body: Resume) -> Resume:
    site = load_site_linked(owner)
    resolve(body, profile_parents(site), FIELDS, standalone_prefix="m:", first_link_own=lambda s, e, src:
            [f for f in FIELDS[s] if getattr(e, f) != getattr(src, f)])
    resolve_header(body.header, _profile_header(site), HEADER_FROM_PROFILE)
    save_resume(owner, body)
    return body


def _link_old_role_resumes(owner: str, old_master: Resume, new_master: Resume) -> None:
    """Role resumes made before linking: an entry is matched to the master entry it was copied from, and only
    the fields where it differs from that OLD master copy count as yours. Comparing against the old copy (not
    the freshly linked master) keeps stale-but-untouched fields following."""
    for doc in get_db().resume_versions.find({"owner_id": owner}):
        try:
            r = Resume.model_validate(doc["resume"])
        except Exception:  # noqa: BLE001 — one odd old version must not block loading the master
            continue
        touched = False
        for s in SECTIONS:
            olds = getattr(old_master, s)
            news = getattr(new_master, s)
            claimed: set[int] = set()
            for e in getattr(r, s):
                if e.ref:
                    continue
                i = next((j for j, o in enumerate(olds) if j not in claimed and _key(s, o) == _key(s, e)), None)
                if i is None or i >= len(news):
                    continue
                claimed.add(i)
                e.ref = news[i].ref
                e.own = [f for f in ROLE_FIELDS[s] if getattr(e, f) != getattr(olds[i], f)]
                touched = True
        if touched:
            get_db().resume_versions.update_one({"_id": doc["_id"], "owner_id": owner},
                                                {"$set": {"resume": r.model_dump()}})


def resolve_version_doc(owner: str, doc: dict, m: Resume | None = None) -> dict:
    """Returns the doc with its resume read through the master. Persists only if something changed."""
    m = m or master(owner)
    r = Resume.model_validate(doc["resume"])
    if resolve_role(r, m):
        doc["resume"] = r.model_dump()
        get_db().resume_versions.update_one({"_id": doc["_id"], "owner_id": owner},
                                            {"$set": {"resume": doc["resume"], "updated_at": utcnow()}})
    return doc
