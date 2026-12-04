from backend import agent
from backend.match import find_skills, match
from .conftest import load_sample, sample_content, sample_resume, signup

JD = """Backend Engineer, AI Platform
We're a Google-backed team that likes to go fast.
Requirements:
- Python and FastAPI; PostgreSQL; Docker
- Experience building AI agents and RAG systems
- Kubernetes in production
Nice to have:
- Go, React, C#
"""


def test_find_skills_boundaries():
    s = find_skills("We use C++ and C#, not C. Google is great, let's go. Golang services. node.js, NodeJS")
    assert "C++" in s and "C#" in s and "Go" in s and "Node.js" in s
    assert find_skills("Let's go to market at Google").get("Go") is None
    assert "C" not in find_skills("C++ only")


def test_match_buckets_and_honest_potential():
    r = sample_resume()
    c = sample_content()
    c["projects"][0]["stack"].append("Kubernetes")         # evidence exists, but not on the resume
    out = match(JD, r, c)
    names = lambda k: {i["skill"] for i in out[k]}  # noqa: E731
    assert {"Python", "FastAPI", "Docker"} <= names("matched")
    assert "Kubernetes" in names("provable") and "RAG" in names("missing")
    assert out["potential"] > out["score"] > 0
    assert "Go" in names("missing")   # listed as nice-to-have; "go fast" and "Google" didn't count twice
    assert next(i for i in out["missing"] if i["skill"] == "Go")["weight"] < next(i for i in out["missing"] if i["skill"] == "RAG")["weight"]


def test_match_endpoint(client):
    load_sample(client)
    out = client.post("/api/app/match", json={"jobDescription": JD}).json()
    assert out["score"] > 0 and out["jdSkills"] >= 8


def test_agent_proposes_swap_then_accept_updates_master(client):
    load_sample(client)
    site = client.get("/api/app/site").json()
    for p in site["content"]["projects"]:
        p["signals"]["commits"] = 5
    jidou = next(p for p in site["content"]["projects"] if p["slug"] == "jidou")
    jidou["signals"].update(commits=400, stars=30, pushedAt="2026-11-30T00:00:00Z")
    client.put("/api/app/site", json=site)
    assert client.post("/api/app/inbox/run").json()["created"] >= 1
    items = client.get("/api/app/inbox").json()
    swap = next(i for i in items if i["payload"]["action"] in ("swap_project", "add_project"))
    assert "Jidou" in swap["title"]
    assert client.post(f"/api/app/inbox/{swap['id']}/accept").status_code == 200
    names = [p["name"] for p in client.get("/api/app/resume").json()["projects"]]
    assert any(n.startswith("Jidou") for n in names) and len(names) == 4
    # handled once; re-running doesn't re-propose the same thing
    assert client.post(f"/api/app/inbox/{swap['id']}/accept").status_code == 409
    client.post("/api/app/inbox/run")
    assert all(i["id"] != swap["id"] for i in client.get("/api/app/inbox").json())


def test_agent_new_skill_and_dismiss(client):
    load_sample(client)
    site = client.get("/api/app/site").json()
    site["content"]["projects"][0]["stack"].append("Redis")
    site["content"]["projects"][1]["stack"].append("Redis")
    client.put("/api/app/site", json=site)
    client.post("/api/app/inbox/run")
    item = next(i for i in client.get("/api/app/inbox").json() if i["payload"].get("skill") == "Redis")
    assert client.post(f"/api/app/inbox/{item['id']}/dismiss").status_code == 200
    client.post("/api/app/inbox/run")
    assert not [i for i in client.get("/api/app/inbox").json() if i["payload"].get("skill") == "Redis"]


def test_project_score_prefers_real_evidence():
    from backend.schemas import Project
    weak = Project(slug="a", title="A")
    strong = Project(slug="b", title="B", live="https://x.dev", highlights=["x", "y"],
                     signals={"commits": 120, "stars": 8, "pushedAt": "2026-11-01T00:00:00Z"})
    assert agent.project_score(strong) > agent.project_score(weak)


def test_tracked_links_count_views_but_not_owner_or_bots(client, make_client):
    load_sample(client)
    link = client.post("/api/app/links", json={"label": "Acme — SWE intern"}).json()
    token = link["token"]
    visitor = make_client()
    r = visitor.get(f"/api/r/{token}").json()
    assert r["resume"]["header"]["name"] == "Anuroop Phukan" and r["resume"]["header"]["phone"] == ""
    assert "label" not in r                                       # your private label never leaks
    visitor.get(f"/api/r/{token}", headers={"user-agent": "LinkedInBot/1.0"})
    client.get(f"/api/r/{token}")                                 # owner previewing
    links = client.get("/api/app/links").json()
    assert links[0]["views"] == 1
    views = client.get(f"/api/app/links/{token}/views").json()
    assert len(views) == 2 and sum(v["bot"] for v in views) == 1
    client.delete(f"/api/app/links/{token}")
    assert visitor.get(f"/api/r/{token}").status_code == 404


def test_link_to_version_and_revoked_when_version_deleted(client, make_client):
    load_sample(client)
    r = sample_resume()
    r["projects"] = r["projects"][:1]
    vid = client.post("/api/app/resume/versions", json={"title": "Short", "resume": r}).json()["id"]
    token = client.post("/api/app/links", json={"label": "v", "versionId": vid, "showPhone": True}).json()["token"]
    v = make_client()
    got = v.get(f"/api/r/{token}").json()["resume"]
    assert len(got["projects"]) == 1 and got["header"]["phone"]
    client.delete(f"/api/app/resume/versions/{vid}")
    assert v.get(f"/api/r/{token}").status_code == 404


def test_overview_checklist(make_client):
    c = make_client()
    signup(c, "newbie")
    o = c.get("/api/app/overview").json()
    assert o["checklist"]["username"] and not o["checklist"]["resume"] and not o["checklist"]["published"]


def test_go_in_skill_list_is_detected():
    assert "Go" in find_skills("- Go and Redis for services")
    assert "Go" not in find_skills("- Go above and beyond for users")


def test_suggestion_resolves_when_user_acts_first(client):
    load_sample(client)
    site = client.get("/api/app/site").json()
    for p in site["content"]["projects"]:
        p["signals"]["commits"] = 5
    next(p for p in site["content"]["projects"] if p["slug"] == "jidou")["signals"].update(commits=400, stars=30)
    client.put("/api/app/site", json=site)
    client.post("/api/app/inbox/run")
    assert any("Jidou" in i["title"] for i in client.get("/api/app/inbox").json())
    r = client.get("/api/app/resume").json()
    r["projects"][-1] = {"name": "Jidou — something", "stack": "", "link": "", "bullets": []}   # user does it by hand
    client.put("/api/app/resume", json=r)
    assert not any("Jidou" in i["title"] for i in client.get("/api/app/inbox").json())
    assert any(i["status"] == "resolved" for i in client.get("/api/app/inbox?status=all").json())
