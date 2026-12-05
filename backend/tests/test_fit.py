"""Role resumes: picked from the master, scored against a role, honest by construction."""
from backend import fit
from backend.tests.conftest import sample_resume


def _master(client):
    r = sample_resume()
    r["projects"] = [
        {"name": "AgentOS — supervisor runtime", "stack": "Python, LangGraph", "link": "",
         "bullets": ["Built a **multi-agent** runtime with tool calling over LLMs", "Added an eval harness (LLM evaluation) for RAG answers"]},
        {"name": "Shopfront", "stack": "React, TypeScript, CSS", "link": "", "bullets": ["Built a storefront UI in React"]},
        {"name": "Ledger", "stack": "FastAPI, PostgreSQL", "link": "", "bullets": ["REST API with Docker"]},
        {"name": "Pixel game", "stack": "Lua", "link": "", "bullets": ["A small platformer"]},
    ]
    r["skills"] = [{"label": "Languages", "items": ["TypeScript", "Python", "Lua"]}, {"label": "AI", "items": ["RAG", "LangGraph"]}]
    assert client.put("/api/app/resume", json=r).status_code == 200
    return r


def test_role_resume_picks_relevant_projects_and_orders_skills(client):
    _master(client)
    vid = client.post("/api/app/resume/versions/role", json={"title": "AI Engineering", "role": "ai-engineer"}).json()["id"]
    v = client.get(f"/api/app/resume/versions/{vid}").json()
    names = [p["name"].split(" — ")[0] for p in v["resume"]["projects"]]
    assert names[0] == "AgentOS" and "Pixel game" not in names
    assert v["resume"]["skills"][0]["label"] == "AI"                 # the role's group comes first
    assert v["resume"]["skills"][1]["items"][0] == "Python"          # Python before TypeScript for AI roles
    report = client.get(f"/api/app/resume/versions/{vid}/fit").json()
    agent = next(p for p in report["projects"] if p["name"] == "AgentOS")
    assert agent["included"] and agent["relevance"] >= 60 and "LLMs" in agent["matched"]
    assert any(g["skill"] == "Vector databases" for g in report["gaps"])
    assert 0 < report["score"] <= report["potential"] <= 100


def test_fit_suggests_adding_relevant_and_dropping_irrelevant(client):
    master = _master(client)
    draft = {**master, "projects": [master["projects"][3], master["projects"][1], master["projects"][2]]}   # no AgentOS
    vid = client.post("/api/app/resume/versions", json={"title": "AI", "role": "ai-engineer", "resume": draft}).json()["id"]
    report = client.get(f"/api/app/resume/versions/{vid}/fit").json()
    kinds = {(s["kind"], s.get("add") or s.get("remove")) for s in report["suggestions"]}
    assert ("add", "agentos") in kinds
    assert ("remove", "pixel game") in kinds


def test_role_resume_cannot_invent_things(client):
    master = _master(client)
    vid = client.post("/api/app/resume/versions/role", json={"title": "AI", "role": "ai-engineer"}).json()["id"]
    fake = {**master, "projects": [{"name": "GPT-7", "stack": "", "link": "", "bullets": ["Trained GPT-7"]}]}
    r = client.put(f"/api/app/resume/versions/{vid}", json={"title": "AI", "role": "ai-engineer", "resume": fake})
    assert r.status_code == 422
    assert client.post("/api/app/resume/versions/role", json={"title": "x", "role": "astronaut"}).status_code == 422


def test_portfolio_project_goes_to_master_before_role_resume(client):
    _master(client)
    site = client.get("/api/app/site").json()
    site["content"]["projects"].append({**site["content"]["projects"][0], "slug": "rag-bot", "title": "RAG bot",
                                        "tagline": "", "highlights": ["Retrieval with pgvector embeddings"], "repo": "", "live": ""}
                                       if site["content"]["projects"] else {"slug": "rag-bot", "title": "RAG bot"})
    assert client.put("/api/app/site", json=site).status_code == 200
    r = client.post("/api/app/resume/master/projects", json={"slug": "rag-bot"}).json()
    assert r["added"] is True and r["project"]["name"].startswith("RAG bot")
    again = client.post("/api/app/resume/master/projects", json={"slug": "rag-bot"}).json()
    assert again["added"] is False
    assert any(p["name"].startswith("RAG bot") for p in client.get("/api/app/resume").json()["projects"])


def test_other_users_cannot_see_or_edit_role_resumes(client, make_client):
    from backend.tests.conftest import signup
    _master(client)
    vid = client.post("/api/app/resume/versions/role", json={"title": "AI", "role": "ai-engineer"}).json()["id"]
    bob = make_client(); signup(bob, "bob")
    assert bob.get(f"/api/app/resume/versions/{vid}/fit").status_code == 404
    assert bob.post(f"/api/app/resume/versions/{vid}/sort-skills").status_code == 404


def test_jd_sharpens_role_weights():
    w = fit.target_weights("frontend", "Requirements:\n- Strong Kafka experience\n")
    assert w["Kafka"] > 0 and w["React"] == 3

