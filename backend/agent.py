"""The resume agent: watches your work and proposes resume updates. It never edits on its own.

Loop:  trigger (GitHub sync, "Run check", cron) → gather evidence → score → propose → you accept/dismiss.

Rules (deterministic, explainable — the LLM is optional polish, not the decision maker):
  1. better_project  A portfolio project that isn't on your resume outranks the weakest resume
                     project → "Swap X for Y?" (or "Add Y?" if the resume has room).
  2. new_skill       A technology used in ≥2 of your projects isn't in your resume's skills.
  3. stack_drift     A resume project's GitHub languages include tech its stack line doesn't list.

Each suggestion has a stable `key`, so a dismissed suggestion is never re-proposed for the same evidence.

The project score is deliberately simple; tuning it against "would the user accept this?" data is
the real AI-engineering work (see README → Agent evaluation).
"""
import hashlib
import math
from datetime import datetime

from pymongo.errors import DuplicateKeyError

from .content import load_resume, load_site, norm, project_key, project_to_resume, save_resume
from .db import get_db, iso, utcnow
from .match import find_skills
from .schemas import PortfolioContent, Project, Resume

MAX_RESUME_PROJECTS = 4


def project_score(p: Project, now: datetime | None = None) -> float:
    s = p.signals
    now = now or utcnow()
    score = 0.0
    score += min(math.log2(1 + s.commits) * 1.2, 9)          # your own commits; log so 400 isn't 10× 40
    score += min(math.log2(1 + s.stars), 6)
    if s.pushedAt:
        try:
            days = (now - datetime.fromisoformat(s.pushedAt.replace("Z", ""))).days
            score += 3 if days < 90 else 1.5 if days < 365 else 0
        except ValueError:
            pass
    score += 2 if p.live else 0
    score += min(len(p.highlights), 4) * 0.75                 # you can describe it → you can defend it
    score += 1 if p.featured else 0
    return round(score, 2)


def _key(*parts: str) -> str:
    return hashlib.sha256("|".join(parts).encode()).hexdigest()[:24]


def _propose(owner: str, key: str, kind: str, title: str, body: str, payload: dict) -> bool:
    try:
        get_db().notifications.insert_one({"owner_id": owner, "key": key, "kind": kind, "title": title, "body": body,
                                           "payload": payload, "status": "open", "created_at": utcnow()})
        return True
    except DuplicateKeyError:
        return False   # already proposed (open, accepted or dismissed) for this exact evidence


def run_checks(owner: str) -> dict:
    resolve_stale(owner)
    content: PortfolioContent = load_site(owner).content
    resume: Resume = load_resume(owner)
    created = 0
    by_key = {project_key(p.title): p for p in content.projects}
    on_resume = {project_key(rp.name) for rp in resume.projects}

    # 1. better_project
    scored_resume = []
    for rp in resume.projects:
        p = by_key.get(project_key(rp.name))
        scored_resume.append((project_score(p) if p else 0.0, rp.name))
    candidates = sorted(((project_score(p), p) for p in content.projects
                         if project_key(p.title) not in on_resume and (p.signals.commits or p.highlights)),
                        key=lambda t: -t[0])
    weakest = min(scored_resume, default=None)
    for score, p in candidates[:3]:
        if len(resume.projects) < MAX_RESUME_PROJECTS:
            created += _propose(owner, _key("add", p.slug, str(p.signals.commits)), "better_project",
                                f"Add {p.title} to your resume?",
                                f"Your resume has room for another project and {p.title} has evidence behind it"
                                f" ({_evidence_line(p)}).",
                                {"action": "add_project", "slug": p.slug, "score": score})
            break
        if weakest and score > weakest[0] + 2:   # a margin, so near-ties don't nag you
            created += _propose(owner, _key("swap", p.slug, weakest[1], str(p.signals.commits)), "better_project",
                                f"Swap {weakest[1].split(' — ')[0]} for {p.title}?",
                                f"{p.title} scores {score} vs {weakest[0]} ({_evidence_line(p)}). "
                                "Newer, verifiable work usually reads stronger.",
                                {"action": "swap_project", "slug": p.slug, "remove": weakest[1], "score": score,
                                 "removeScore": weakest[0]})
            break

    # 2. new_skill
    resume_skills = {norm(i) for g in resume.skills for i in g.items}
    resume_canon = set(find_skills(", ".join(i for g in resume.skills for i in g.items)))
    usage: dict[str, list[str]] = {}
    for p in content.projects:
        for s in find_skills(" ".join([*p.stack, *p.signals.languages])):
            usage.setdefault(s, []).append(p.title)
    for skill, projects in sorted(usage.items(), key=lambda kv: -len(kv[1])):
        if len(projects) >= 2 and skill not in resume_canon and norm(skill) not in resume_skills:
            created += _propose(owner, _key("skill", skill), "new_skill", f"Add {skill} to your skills?",
                                f"You used {skill} in {', '.join(projects[:3])}, but it isn't in your resume's skills.",
                                {"action": "add_skill", "skill": skill, "projects": projects[:5]})

    # 3. stack_drift
    for rp in resume.projects:
        p = by_key.get(project_key(rp.name))
        if not p or not p.signals.languages:
            continue
        listed = set(find_skills(rp.stack))
        extra = [lang for lang in p.signals.languages[:4] if find_skills(lang) and not set(find_skills(lang)) & listed]
        if extra:
            created += _propose(owner, _key("stack", p.slug, *extra), "stack_drift",
                                f"Update the stack line for {p.title}?",
                                f"GitHub shows {', '.join(extra)} in {p.title}, but the resume lists \"{rp.stack}\".",
                                {"action": "extend_stack", "name": rp.name, "add": extra})
    return {"created": created}


def _evidence_line(p: Project) -> str:
    bits = []
    if p.signals.commits:
        bits.append(f"{p.signals.commits} commits by you")
    if p.signals.stars:
        bits.append(f"{p.signals.stars}★")
    if p.live:
        bits.append("live demo")
    if p.highlights:
        bits.append(f"{len(p.highlights)} highlights")
    return ", ".join(bits) or "in your portfolio"


def apply(owner: str, doc: dict) -> Resume:
    """Accepting a suggestion edits the MASTER resume (that's the user's own decision, so no honesty block)."""
    payload = doc["payload"]
    resume = load_resume(owner)
    content = load_site(owner).content
    action = payload.get("action")
    if action in ("add_project", "swap_project"):
        p = next((x for x in content.projects if x.slug == payload["slug"]), None)
        if not p:
            raise ValueError("That project no longer exists in your portfolio.")
        if action == "swap_project":
            resume.projects = [rp for rp in resume.projects if rp.name != payload["remove"]]
        if project_key(p.title) not in {project_key(rp.name) for rp in resume.projects}:
            resume.projects.append(project_to_resume(p))
    elif action == "add_skill":
        skill = payload["skill"]
        group = next((g for g in resume.skills if norm(g.label) in ("tools", "skills", "technologies")), None)
        if group is None:
            from .schemas import ResumeSkills
            group = ResumeSkills(label="Tools", items=[])
            resume.skills.append(group)
        if norm(skill) not in {norm(i) for i in group.items}:
            group.items.append(skill)
    elif action == "extend_stack":
        for rp in resume.projects:
            if rp.name == payload["name"]:
                rp.stack = ", ".join([*(s for s in rp.stack.split(", ") if s), *payload["add"]])[:200]
    else:
        raise ValueError("Unknown suggestion.")
    resume = Resume.model_validate(resume.model_dump())
    save_resume(owner, resume)
    return resume


def still_valid(doc: dict, resume: Resume, content: PortfolioContent) -> bool:
    """Suggestions go stale when you act on your own (e.g. you added the project by hand)."""
    pl = doc["payload"]
    on_resume = {project_key(rp.name) for rp in resume.projects}
    if pl.get("action") in ("add_project", "swap_project"):
        p = next((x for x in content.projects if x.slug == pl["slug"]), None)
        return bool(p) and project_key(p.title) not in on_resume
    if pl.get("action") == "add_skill":
        return norm(pl["skill"]) not in {norm(i) for g in resume.skills for i in g.items}
    if pl.get("action") == "extend_stack":
        rp = next((x for x in resume.projects if x.name == pl["name"]), None)
        return bool(rp) and any(a.lower() not in rp.stack.lower() for a in pl["add"])
    return True


def resolve_stale(owner: str) -> int:
    resume, content = load_resume(owner), load_site(owner).content
    stale = [d["_id"] for d in get_db().notifications.find({"owner_id": owner, "status": "open"})
             if not still_valid(d, resume, content)]
    if stale:
        get_db().notifications.update_many({"_id": {"$in": stale}}, {"$set": {"status": "resolved", "handled_at": utcnow()}})
    return len(stale)


def notification_out(d: dict) -> dict:
    return {"id": str(d["_id"]), "kind": d["kind"], "title": d["title"], "body": d["body"], "status": d["status"],
            "payload": d["payload"], "createdAt": iso(d["created_at"])}
