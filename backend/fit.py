"""Role fit: which of your projects belong on the resume for a given kind of job. No AI.

A role resume (e.g. "AI Engineering") is a child of the master resume. Its target is a weighted
skill profile: a preset for the role, optionally sharpened by a pasted job description (the JD's
own weights win where they overlap). Every project you have, on the master resume or only in your
portfolio, gets a relevance score against that profile, which drives the suggestions:

  add      a relevant project you haven't put on this resume
  swap     a much more relevant project than the weakest one you have on it
  remove   something on this resume that barely relates to the role
  gaps     important skills for the role that nothing you have shows

Relevance is weighted skill overlap, not semantics: "built a RAG pipeline" matches RAG, "made the
search smarter" doesn't. That's deliberate: it's fast, free, explainable ("matched: LLMs, RAG"),
and it rewards writing concrete bullets. An LLM can later add judgement on top of these facts.
"""
from .match import _weights, find_skills

# Canonical names come from match.TAXONOMY. Weights: 3 = core, 2 = expected, 1 = plus.
ROLES: dict[str, dict] = {
    "ai-engineer": {"label": "AI Engineering", "skills": {
        "LLMs": 3, "RAG": 3, "AI agents": 3, "Python": 3, "LLM evaluation": 2.5, "Tool calling": 2, "Embeddings": 2,
        "Vector databases": 2, "Prompt engineering": 1.5, "FastAPI": 1.5, "LangGraph": 1.5, "LangChain": 1,
        "OpenAI API": 1, "Claude / Anthropic API": 1, "Fine-tuning": 1, "Hugging Face": 1, "Docker": 1,
        "REST": 1, "Pydantic": 1, "Observability": 1, "MLOps": 1, "asyncio": 1}},
    "ml-engineer": {"label": "ML Engineering", "skills": {
        "Machine learning": 3, "Python": 3, "PyTorch": 2.5, "Deep learning": 2.5, "MLOps": 2, "scikit-learn": 2,
        "TensorFlow": 1.5, "NLP": 1.5, "Computer vision": 1.5, "Pandas": 1.5, "NumPy": 1.5, "Fine-tuning": 1.5,
        "Hugging Face": 1.5, "Docker": 1, "SQL": 1, "Spark": 1, "AWS": 1, "LLMs": 1}},
    "backend": {"label": "Backend", "skills": {
        "Python": 2, "Go": 2, "Java": 2, "Node.js": 2, "REST": 3, "PostgreSQL": 2.5, "System design": 2.5,
        "Distributed systems": 2, "Authentication": 2, "Docker": 2, "Redis": 2, "FastAPI": 1.5, "Django": 1.5,
        "Spring": 1.5, "MongoDB": 1.5, "Kafka": 1.5, "Microservices": 1.5, "Testing": 1.5, "SQL": 1.5,
        "Authorization / RBAC": 1, "Multi-tenancy": 1, "Concurrency": 1, "gRPC": 1, "CI/CD": 1, "AWS": 1}},
    "frontend": {"label": "Frontend", "skills": {
        "React": 3, "TypeScript": 3, "JavaScript": 2.5, "CSS": 2.5, "HTML": 2, "Next.js": 2, "Testing": 1.5,
        "Vue": 1, "Svelte": 1, "Figma": 1, "GraphQL": 1, "REST": 1, "WebSockets": 1, "Vercel": 1}},
    "fullstack": {"label": "Full-stack", "skills": {
        "React": 2.5, "TypeScript": 2.5, "Node.js": 2, "REST": 2.5, "PostgreSQL": 2, "MongoDB": 1.5, "Python": 1.5,
        "Next.js": 1.5, "Authentication": 1.5, "Docker": 1.5, "CSS": 1.5, "FastAPI": 1, "Express": 1,
        "Testing": 1, "CI/CD": 1, "Vercel": 1, "AWS": 1}},
    "data-engineer": {"label": "Data Engineering", "skills": {
        "SQL": 3, "Python": 3, "ETL": 3, "Spark": 2.5, "Airflow": 2, "Data modeling": 2, "Kafka": 2, "dbt": 1.5,
        "Snowflake": 1.5, "BigQuery": 1.5, "PostgreSQL": 1.5, "Pandas": 1.5, "AWS": 1.5, "Docker": 1}},
    "devops": {"label": "DevOps / Cloud", "skills": {
        "Docker": 3, "Kubernetes": 3, "CI/CD": 3, "AWS": 2.5, "Terraform": 2.5, "Linux": 2, "Observability": 2,
        "GCP": 1.5, "Azure": 1.5, "Bash": 1.5, "Nginx": 1, "Python": 1, "Security": 1, "Serverless": 1}},
    "security": {"label": "Security", "skills": {
        "Security": 3, "Authentication": 2.5, "Authorization / RBAC": 2.5, "Networking": 2, "Linux": 2,
        "Python": 2, "Multi-tenancy": 1, "AWS": 1, "Docker": 1, "Bash": 1}},
}


def role_options() -> list[dict]:
    return [{"id": k, "label": v["label"]} for k, v in ROLES.items()]


def target_weights(role: str, jd: str = "") -> dict[str, float]:
    w = dict(ROLES.get(role, {}).get("skills", {}))
    for skill, jw in _weights(jd).items() if jd.strip() else []:
        w[skill] = max(w.get(skill, 0), jw)   # the JD sharpens the preset; it never lowers it
    return w


def _key(name: str) -> str:
    return " ".join(name.split(" — ")[0].lower().split())


def _relevance(skills: dict[str, int], weights: dict[str, float], ceiling: float) -> tuple[int, list[str]]:
    hit = sorted((s for s in skills if s in weights), key=lambda s: -weights[s])
    got = sum(weights[s] for s in hit)
    return min(100, round(100 * got / ceiling)) if ceiling else 0, hit[:6]


def fit(resume: dict, master: dict, content: dict, readmes: dict[str, str], role: str, jd: str = "") -> dict:
    """resume = the role resume; master = master resume; content = portfolio; readmes = repo url -> README text."""
    weights = target_weights(role, jd)
    if not weights:
        return {"score": 0, "potential": 0, "projects": [], "suggestions": [], "gaps": [], "covered": [], "role": role}
    # A great project hits the role's 5 biggest skills; that's "100% relevant". (Hitting all 20 isn't realistic.)
    ceiling = sum(sorted(weights.values(), reverse=True)[:5])

    portfolio = {_key(p["title"]): p for p in content.get("projects", [])}
    on_master = {_key(p["name"]) for p in master.get("projects", [])}
    included = [_key(p["name"]) for p in resume.get("projects", [])]

    cands: dict[str, dict] = {}
    for p in master.get("projects", []):
        k = _key(p["name"])
        port = portfolio.get(k, {})
        text = " ".join([p["name"], p["stack"], *p["bullets"], port.get("tagline", ""), *port.get("stack", []),
                         *port.get("highlights", []), *port.get("signals", {}).get("languages", []),
                         readmes.get((port.get("repo") or p["link"] or "").lower(), "")[:6000]])
        cands[k] = {"key": k, "name": p["name"].split(" — ")[0], "onMaster": True, "slug": port.get("slug", ""), "text": text,
                    "signals": port.get("signals", {})}
    for k, port in portfolio.items():
        if k in cands:
            continue
        text = " ".join([port["title"], port.get("tagline", ""), *port.get("stack", []), *port.get("highlights", []),
                         port.get("category", ""), *port.get("signals", {}).get("languages", []),
                         readmes.get((port.get("repo") or "").lower(), "")[:6000]])
        cands[k] = {"key": k, "name": port["title"], "onMaster": False, "slug": port["slug"], "text": text,
                    "signals": port.get("signals", {})}

    projects = []
    for c in cands.values():
        score, hits = _relevance(find_skills(c["text"]), weights, ceiling)
        projects.append({"key": c["key"], "name": c["name"], "slug": c["slug"], "onMaster": c["onMaster"],
                         "included": c["key"] in included, "relevance": score, "matched": hits,
                         "commits": int(c["signals"].get("commits") or 0)})
    # included first in resume order, then the rest by relevance
    order = {k: i for i, k in enumerate(included)}
    projects.sort(key=lambda p: (not p["included"], order.get(p["key"], 0), -p["relevance"]))

    inc = [p for p in projects if p["included"]]
    out = sorted((p for p in projects if not p["included"]), key=lambda p: (-p["relevance"], -p["commits"]))
    label = ROLES.get(role, {}).get("label", "this role")
    suggestions = []
    weakest = min(inc, key=lambda p: p["relevance"]) if inc else None
    for p in out:
        if p["relevance"] < 30 or len(suggestions) >= 4:
            break
        if weakest and len(inc) >= 4 and p["relevance"] >= weakest["relevance"] + 20:
            suggestions.append({"kind": "swap", "add": p["key"], "remove": weakest["key"],
                                "text": f"Swap {weakest['name']} for {p['name']}",
                                "why": f"{p['relevance']}% vs {weakest['relevance']}% relevant to {label}"
                                       + (f" (shows {', '.join(p['matched'][:3])})" if p["matched"] else "")})
            weakest = None
        elif len(inc) < 4:
            suggestions.append({"kind": "add", "add": p["key"], "text": f"Add {p['name']}",
                                "why": f"{p['relevance']}% relevant: shows {', '.join(p['matched'][:3])}"
                                       + ("" if p["onMaster"] else ". It's in your projects but not on your master resume yet; adding puts it there too.")})
    for p in inc:
        if p["relevance"] < 15 and len(inc) > 2:
            suggestions.append({"kind": "remove", "remove": p["key"], "text": f"Drop {p['name']}?",
                                "why": f"Only {p['relevance']}% relevant to {label}. A shorter, sharper resume reads better."})

    # Coverage: of the role's important skills, how many does this resume show anywhere?
    resume_txt = " ".join([resume["header"].get("tagline", ""),
                           *(" ".join([x["role"], *x["bullets"]]) for x in resume.get("experience", [])),
                           *(" ".join([x["name"], x["stack"], *x["bullets"]]) for x in resume.get("projects", [])),
                           *(", ".join(g["items"]) for g in resume.get("skills", []))])
    on_resume = find_skills(resume_txt)
    top = sorted(weights.items(), key=lambda kv: -kv[1])[:14]
    total = sum(w for _, w in top) or 1
    covered = [s for s, _ in top if s in on_resume]
    score = round(100 * sum(w for s, w in top if s in on_resume) / total)
    evidence = find_skills(" ".join(c["text"] for c in cands.values()) + " " +
                           " ".join(", ".join(g["items"]) for g in master.get("skills", [])))
    provable = [s for s, _ in top if s not in on_resume and s in evidence]
    potential = round(100 * sum(w for s, w in top if s in on_resume or s in evidence) / total)
    gaps = [{"skill": s, "weight": w, "provable": s in evidence} for s, w in top if s not in on_resume and w >= 1.5]
    return {"role": role, "label": label, "score": score, "potential": potential, "covered": covered,
            "provable": provable, "gaps": gaps, "projects": projects, "suggestions": suggestions}


def order_skills(resume: dict, weights: dict[str, float]) -> dict:
    """Within each skills group, put what this role cares about first. Never adds or removes a skill."""
    def rank(item: str) -> float:
        found = find_skills(item)
        return -max((weights.get(s, 0) for s in found), default=0)
    groups = [{**g, "items": sorted(g["items"], key=rank)} for g in resume.get("skills", [])]
    # a group's strength = mean of its 3 most relevant items, so "AI: RAG, LangGraph" beats "Languages: Python, Lua, …"
    groups.sort(key=lambda g: sum(sorted(rank(i) for i in g["items"])[:3]) / 3)
    return {**resume, "skills": groups}
