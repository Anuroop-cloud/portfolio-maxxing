"""Tenant isolation: user B must never read or change user A's data, even with A's ids."""
from .conftest import load_sample, sample_resume, signup


def test_users_cannot_touch_each_others_data(make_client):
    a, b = make_client(), make_client()
    signup(a, "alpha")
    signup(b, "bravo")
    load_sample(a)
    vid = a.post("/api/app/resume/versions", json={"title": "A's version", "resume": sample_resume()}).json()["id"]
    token = a.post("/api/app/links", json={"label": "A link", "versionId": vid}).json()["token"]
    png = b"\x89PNG\r\n\x1a\n" + b"\0" * 16
    a.post("/api/app/media", content=png)
    a.put("/api/app/ai/settings", json={"provider": "openai", "apiKey": "sk-alpha-secret"})

    # B sees an empty workspace…
    assert b.get("/api/app/site").json()["content"]["projects"] == []
    assert b.get("/api/app/resume").json()["experience"] == []
    assert b.get("/api/app/resume/versions").json() == []
    assert b.get("/api/app/links").json() == []
    assert b.get("/api/app/ai/settings").json()["hasKey"] is False
    # …and A's ids are 404 for B, not 403 (no existence leak)
    assert b.get(f"/api/app/resume/versions/{vid}").status_code == 404
    assert b.delete(f"/api/app/resume/versions/{vid}").status_code == 404
    assert b.post("/api/app/links", json={"label": "x", "versionId": vid}).status_code == 404
    assert b.get(f"/api/app/links/{token}/views").status_code == 404
    assert b.delete(f"/api/app/links/{token}").status_code == 404
    assert b.post("/api/app/match", json={"jobDescription": "Python FastAPI MongoDB engineer role", "versionId": vid}).status_code == 404
    # A's data is intact
    assert a.get(f"/api/app/resume/versions/{vid}").status_code == 200
    assert len(a.get("/api/app/links").json()) == 1


def test_inbox_items_are_private(make_client):
    a, b = make_client(), make_client()
    signup(a, "alpha2")
    signup(b, "bravo2")
    load_sample(a)
    site = a.get("/api/app/site").json()
    site["content"]["projects"][0]["signals"]["commits"] = 300
    a.put("/api/app/site", json=site)
    a.put("/api/app/resume", json={**sample_resume(), "projects": sample_resume()["projects"][1:]})
    a.post("/api/app/inbox/run")
    items = a.get("/api/app/inbox").json()
    assert items
    nid = items[0]["id"]
    assert b.get("/api/app/inbox").json() == []
    assert b.post(f"/api/app/inbox/{nid}/accept").status_code == 404
    assert b.post(f"/api/app/inbox/{nid}/dismiss").status_code == 404
