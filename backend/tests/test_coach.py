"""Resume coach: free lint, the honesty guard on AI rewrites, the "/" command, groups and hidden projects."""
import json

from backend import ai, coach
from .conftest import load_sample, sample_resume


def test_lint_flags_what_to_cut_and_fix():
    r = sample_resume()
    r["projects"][0]["bullets"] = ["Worked on various features for the app successfully", "x " * 120,
                                   "Built A", "Built B", "Built C"]
    found = coach.lint(r, pages=2)
    texts = " ".join(f["text"] for f in found)
    assert "Runs to 2 pages" in texts and "5 bullets" in texts
    assert any(f["id"] == "p0.0" and "Starts with" in f["text"] for f in found)
    assert any(f["id"] == "p0.0" and "Filler" in f["text"] for f in found)
    assert any(f["id"] == "p0.1" and "characters" in f["text"] for f in found)


def test_guard_blocks_invented_numbers_and_skills():
    assert coach.guard("Built a **FastAPI** service", "Built a **FastAPI** service in Python", {"Python"}) == []
    assert coach.guard("Built a FastAPI service", "Built a FastAPI service serving 10k users", set())
    assert coach.guard("Built a FastAPI service", "Built a FastAPI service on Kubernetes", set())


def test_review_drops_rewrites_that_add_facts(client, monkeypatch):
    load_sample(client)
    client.put("/api/app/ai/settings", json={"provider": "anthropic", "apiKey": "k-review"})
    r = sample_resume()
    b0 = r["projects"][0]["bullets"][0]
    fake = {"summary": "Tighten bullets.", "edits": [
        {"id": "p0.0", "new": "Shipped " + b0[6:60], "why": "stronger verb"},          # a pure rephrase: kept
        {"id": "p0.1", "new": "Cut latency by 73% for 2M users", "why": "impact"},     # invented: dropped
        {"id": "zz.9", "new": "nonsense", "why": ""}],                                   # unknown id: dropped
        "cuts": [{"id": "p0.2", "why": "redundant"}]}
    calls = []
    monkeypatch.setattr(ai, "call_model", lambda *a, **k: calls.append(a) or json.dumps(fake))
    body = {"resume": r, "role": "ai-engineer", "pages": 1}
    out = client.post("/api/app/ai/review", json=body).json()
    assert [e["id"] for e in out["edits"]] == ["p0.0"] and out["dropped"] == 2
    assert out["cuts"][0]["id"] == "p0.2" and out["cached"] is False
    again = client.post("/api/app/ai/review", json=body).json()
    assert again["cached"] is True and len(calls) == 1                     # same input: no second bill
    # the resume text is sent as data inside JSON, with the role's skills
    sent = json.loads(calls[0][4][0]["content"])
    assert "p0.0" in sent["BULLETS"] and "LLMs" in sent["TARGET"]["scans_for"]


def test_assist_warns_instead_of_silently_inventing(client, monkeypatch):
    load_sample(client)
    client.put("/api/app/ai/settings", json={"provider": "openai", "apiKey": "sk-assist"})
    monkeypatch.setattr(ai, "call_model", lambda *a, **k: "Built a FastAPI service handling 50k requests/day")
    out = client.post("/api/app/ai/assist", json={"text": "made a fastapi service", "instruction": "punchier"}).json()
    assert out["text"].startswith("Built") and any("50k" in w for w in out["warnings"])
    monkeypatch.setattr(ai, "call_model", lambda *a, **k: "Built a **FastAPI** service")
    assert client.post("/api/app/ai/assist", json={"text": "made a fastapi service", "instruction": "shorten"}).json()["warnings"] == []


def test_ai_routes_need_a_key(client):
    assert client.post("/api/app/ai/assist", json={"text": "x", "instruction": "shorten"}).status_code == 400


def test_check_is_free_and_works_for_master(client):
    load_sample(client)
    out = client.post("/api/app/resume/check", json={"resume": sample_resume(), "role": "backend", "pages": 1}).json()
    assert isinstance(out["lint"], list) and out["fit"]["label"] == "Backend" and 0 <= out["fit"]["score"] <= 100
    assert client.post("/api/app/resume/check", json={"resume": sample_resume()}).json()["fit"] is None


def test_groups_migrate_and_hidden_projects_never_reach_the_public_page(client):
    load_sample(client)
    site = client.get("/api/app/site").json()
    p0, p1 = site["content"]["projects"][0], site["content"]["projects"][1]
    p0.update(category="Old group", groups=[])                         # legacy shape
    p1.update(groups=["AI agents", "Backend", "AI agents"], hidden=True)
    assert client.put("/api/app/site", json=site).status_code == 200
    saved = {p["slug"]: p for p in client.get("/api/app/site").json()["content"]["projects"]}
    assert saved[p0["slug"]]["groups"] == ["Old group"]
    assert saved[p1["slug"]]["groups"] == ["AI agents", "Backend"] and saved[p1["slug"]]["category"] == "AI agents"
    client.put("/api/app/username", json={"username": client.get("/api/me").json()["username"]})
    site = client.get("/api/app/site").json(); site["published"] = True
    client.put("/api/app/site", json=site)
    pub = client.get(f"/api/public/u/{client.get('/api/me').json()['username']}").json()
    assert p1["slug"] not in {p["slug"] for p in pub["content"]["projects"]}
    assert p1["title"] not in json.dumps(pub)
