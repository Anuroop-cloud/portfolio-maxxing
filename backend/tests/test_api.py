"""API tests against an in-memory MongoDB (mongomock). The AI provider is mocked: no network."""
import json

import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient

from backend import ai, config, db
from backend.resume_tex import render_tex
from backend.schemas import Resume
from backend.security import hash_password

PASSWORD = "correct horse battery staple"


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setattr(config, "MONGODB_URI", "")
    monkeypatch.setattr(config, "MONGO_MOCK", True)
    monkeypatch.setattr(config, "ADMIN_PASSWORD_HASH", hash_password(PASSWORD))
    monkeypatch.setattr(config, "APP_SECRET", Fernet.generate_key().decode())
    db.reset_for_tests()
    from backend.main import app
    with TestClient(app, base_url="http://testserver") as c:
        yield c
    db.reset_for_tests()


def login(c):
    r = c.post("/api/admin/login", json={"password": PASSWORD})
    assert r.status_code == 200, r.text


def master() -> dict:
    return json.loads((config.SHARED_DIR / "resume.json").read_text())


# ── Auth ──────────────────────────────────────────────────────────────────────
def test_admin_requires_login(client):
    assert client.get("/api/admin/site").status_code == 401
    assert client.put("/api/admin/resume", json=master()).status_code == 401


def test_login_sets_httponly_strict_cookie(client):
    r = client.post("/api/admin/login", json={"password": PASSWORD})
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie and "path=/api" in cookie
    assert client.get("/api/admin/me").status_code == 200


def test_wrong_password_is_throttled_after_five_failures(client):
    for _ in range(config.LOGIN_MAX_FAILURES):
        assert client.post("/api/admin/login", json={"password": "nope"}).status_code == 401
    # even the right password is refused while locked out
    assert client.post("/api/admin/login", json={"password": PASSWORD}).status_code == 429


def test_logout_invalidates_session(client):
    login(client)
    client.post("/api/admin/logout")
    assert client.get("/api/admin/me").status_code == 401


def test_cross_origin_write_is_blocked(client):
    login(client)
    r = client.put("/api/admin/resume", json=master(), headers={"origin": "https://evil.example"})
    assert r.status_code == 403
    r = client.put("/api/admin/resume", json=master(), headers={"origin": "http://testserver"})
    assert r.status_code == 200


# ── Public endpoints ──────────────────────────────────────────────────────────
def test_public_site_falls_back_to_defaults_and_hides_phone(client):
    r = client.get("/api/site").json()
    assert r["theme"] == "jidou"
    assert r["content"]["person"]["name"] == "Anuroop Phukan"
    assert r["content"]["person"]["phone"] == ""  # showPhone is false by default


def test_public_resume_hides_phone(client):
    assert client.get("/api/resume").json()["header"]["phone"] == ""


def test_site_update_roundtrip_and_theme_validation(client):
    login(client)
    site = client.get("/api/admin/site").json()
    site["theme"] = "neobrutal"
    site["content"]["person"]["headline"] = "Changed"
    assert client.put("/api/admin/site", json=site).status_code == 200
    pub = client.get("/api/site").json()
    assert pub["theme"] == "neobrutal" and pub["content"]["person"]["headline"] == "Changed"
    site["theme"] = "not-a-theme"
    assert client.put("/api/admin/site", json=site).status_code == 422


def test_unknown_fields_are_rejected(client):
    login(client)
    bad = master()
    bad["header"]["salary"] = "1M"
    assert client.put("/api/admin/resume", json=bad).status_code == 422


# ── Media ─────────────────────────────────────────────────────────────────────
def test_media_upload_accepts_png_rejects_svg(client):
    login(client)
    png = b"\x89PNG\r\n\x1a\n" + b"\0" * 64
    r = client.post("/api/admin/media", content=png, headers={"content-type": "image/png"})
    assert r.status_code == 200
    got = client.get(r.json()["url"])
    assert got.status_code == 200 and got.headers["content-type"] == "image/png"
    svg = b"<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"
    assert client.post("/api/admin/media", content=svg, headers={"content-type": "image/png"}).status_code == 415


def test_media_size_limit(client):
    login(client)
    big = b"\x89PNG\r\n\x1a\n" + b"\0" * config.MAX_IMAGE_BYTES
    assert client.post("/api/admin/media", content=big).status_code == 413


# ── Resume: LaTeX + versions + honesty guard ──────────────────────────────────
def test_tex_escapes_special_characters():
    r = Resume.model_validate(master())
    r.experience[0].bullets = ["Cut cost 50% & saved $3 on #1 item_name {x} ~ ^ \\ → done"]
    tex = render_tex(r)
    assert r"50\% \& saved \$3 on \#1 item\_name \{x\}" in tex
    assert r"$\rightarrow$" in tex


def test_tex_bold_markup():
    r = Resume.model_validate(master())
    r.experience[0].bullets = ["Built **FastAPI** service", "Unbalanced ** stays literal"]
    tex = render_tex(r)
    assert r"Built \textbf{FastAPI} service" in tex
    assert "Unbalanced ** stays literal" in tex


def test_version_with_invented_skill_is_rejected(client):
    login(client)
    r = master()
    r["skills"][0]["items"].append("Kubernetes")
    res = client.post("/api/admin/resume/versions", json={"title": "Infra role", "resume": r})
    assert res.status_code == 422
    assert "Kubernetes" in json.dumps(res.json())


def test_version_crud(client):
    login(client)
    r = master()
    r["projects"] = r["projects"][:2]  # dropping things is allowed
    vid = client.post("/api/admin/resume/versions", json={"title": "Backend @ X", "company": "X",
                                                          "jobDescription": "jd", "resume": r}).json()["id"]
    assert [v["id"] for v in client.get("/api/admin/resume/versions").json()] == [vid]
    assert len(client.get(f"/api/admin/resume/versions/{vid}").json()["resume"]["projects"]) == 2
    assert client.delete(f"/api/admin/resume/versions/{vid}").status_code == 200
    assert client.get(f"/api/admin/resume/versions/{vid}").status_code == 404
    assert client.get("/api/admin/resume/versions/not-an-id").status_code == 404


def test_pin_facts_restores_dates_and_honesty_flags_numbers():
    m = Resume.model_validate(master())
    d = m.model_copy(deep=True)
    d.experience[1].start = "Jan 2020"                      # model tried to stretch tenure
    d.experience[1].bullets[0] = "Cut latency by 73% for 10k users"  # numbers not in master
    pinned = ai.pin_facts(m, d)
    assert pinned.experience[1].start == m.experience[1].start
    errors, warnings = ai.honesty_check(m, pinned)
    assert not errors
    assert any("73%" in w for w in warnings)


# ── AI settings + tailoring (provider mocked) ─────────────────────────────────
def test_ai_key_is_encrypted_and_never_returned(client):
    login(client)
    key = "sk-ant-test-1234567890abcd"
    s = client.put("/api/admin/ai/settings", json={"provider": "anthropic", "apiKey": key}).json()
    assert s["hasKey"] and s["keyHint"] == "…abcd"
    assert key not in json.dumps(s)
    stored = db.get_db().ai_settings.find_one({"owner_id": config.OWNER_ID})
    assert key not in json.dumps(stored, default=str)


def test_tailor_without_key_is_400(client):
    login(client)
    r = client.post("/api/admin/ai/tailor", json={"jobDescription": "Backend engineer, Python, FastAPI, MongoDB."})
    assert r.status_code == 400


def test_tailor_pins_facts_and_reports_invented_skill(client, monkeypatch):
    login(client)
    client.put("/api/admin/ai/settings", json={"provider": "openai", "apiKey": "sk-test-xyz9"})
    calls = []

    def fake(provider, key, model, system, messages):
        calls.append((provider, key, model))
        out = master()
        out["experience"].reverse()
        out["experience"][0]["end"] = "2030"                 # should be pinned back
        out["skills"][0]["items"].append("Rust")             # invented -> error
        return "Sure! ```json\n" + json.dumps({"resume": out, "notes": "Reordered."}) + "\n```"

    monkeypatch.setattr(ai, "call_model", fake)
    r = client.post("/api/admin/ai/tailor", json={"jobDescription": "Backend engineer, Python, FastAPI, MongoDB."})
    assert r.status_code == 200, r.text
    body = r.json()
    assert calls == [("openai", "sk-test-xyz9", "")]  # decrypted key reached the provider call
    assert body["resume"]["experience"][0]["company"] == "HealthSutra"
    assert body["resume"]["experience"][0]["end"] == "Present"
    assert any("Rust" in e for e in body["errors"])
    assert body["notes"] == "Reordered."


def test_tailor_retries_once_on_invalid_json(client, monkeypatch):
    login(client)
    client.put("/api/admin/ai/settings", json={"provider": "anthropic", "apiKey": "k-0000"})
    replies = iter(["not json", json.dumps({"resume": master(), "notes": "ok"})])
    monkeypatch.setattr(ai, "call_model", lambda *a: next(replies))
    r = client.post("/api/admin/ai/tailor", json={"jobDescription": "Backend engineer, Python, FastAPI, MongoDB."})
    assert r.status_code == 200 and r.json()["errors"] == []


def test_origin_check_accepts_forwarded_host_from_proxy(client):
    login(client)
    r = client.put("/api/admin/resume", json=master(),
                   headers={"origin": "http://localhost:5173", "x-forwarded-host": "localhost:5173"})
    assert r.status_code == 200
    r = client.put("/api/admin/resume", json=master(),
                   headers={"origin": "https://evil.example", "x-forwarded-host": "localhost:5173"})
    assert r.status_code == 403
