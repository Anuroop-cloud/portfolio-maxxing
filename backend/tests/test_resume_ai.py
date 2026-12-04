"""Resume storage, LaTeX, versions, honesty guard, AI tailoring (provider mocked)."""
import json

from backend import ai, db
from backend.resume_tex import render_tex
from backend.schemas import Resume
from .conftest import load_sample, sample_resume


def test_unknown_fields_rejected(client):
    bad = sample_resume()
    bad["header"]["salary"] = "1M"
    assert client.put("/api/app/resume", json=bad).status_code == 422


def test_tex_escapes_special_characters():
    r = Resume.model_validate(sample_resume())
    r.experience[0].bullets = ["Cut cost 50% & saved $3 on #1 item_name {x} ~ ^ \\ → done"]
    tex = render_tex(r)
    assert r"50\% \& saved \$3 on \#1 item\_name \{x\}" in tex
    assert r"$\rightarrow$" in tex


def test_tex_bold_markup():
    r = Resume.model_validate(sample_resume())
    r.experience[0].bullets = ["Built **FastAPI** service", "Unbalanced ** stays literal"]
    tex = render_tex(r)
    assert r"Built \textbf{FastAPI} service" in tex and "Unbalanced ** stays literal" in tex


def test_version_with_invented_skill_is_rejected(client):
    load_sample(client)
    r = sample_resume()
    r["skills"][0]["items"].append("Kubernetes")
    res = client.post("/api/app/resume/versions", json={"title": "Infra role", "resume": r})
    assert res.status_code == 422 and "Kubernetes" in json.dumps(res.json())


def test_version_crud(client):
    load_sample(client)
    r = sample_resume()
    r["projects"] = r["projects"][:2]
    vid = client.post("/api/app/resume/versions", json={"title": "Backend @ X", "company": "X",
                                                        "jobDescription": "jd", "resume": r}).json()["id"]
    assert [v["id"] for v in client.get("/api/app/resume/versions").json()] == [vid]
    assert len(client.get(f"/api/app/resume/versions/{vid}").json()["resume"]["projects"]) == 2
    assert client.delete(f"/api/app/resume/versions/{vid}").status_code == 200
    assert client.get(f"/api/app/resume/versions/{vid}").status_code == 404
    assert client.get("/api/app/resume/versions/not-an-id").status_code == 404


def test_pin_facts_restores_dates_and_honesty_flags_numbers():
    m = Resume.model_validate(sample_resume())
    d = m.model_copy(deep=True)
    d.experience[1].start = "Jan 2020"
    d.experience[1].bullets[0] = "Cut latency by 73% for 10k users"
    pinned = ai.pin_facts(m, d)
    assert pinned.experience[1].start == m.experience[1].start
    errors, warnings = ai.honesty_check(m, pinned)
    assert not errors and any("73%" in w for w in warnings)


def test_media_upload_rules(client):
    png = b"\x89PNG\r\n\x1a\n" + b"\0" * 64
    r = client.post("/api/app/media", content=png)
    assert r.status_code == 200
    got = client.get(r.json()["url"])
    assert got.status_code == 200 and got.headers["content-type"] == "image/png"
    svg = b"<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>"
    assert client.post("/api/app/media", content=svg).status_code == 415
    assert client.post("/api/app/media", content=png + b"\0" * (4 * 1024 * 1024)).status_code == 413


def test_ai_key_is_encrypted_and_never_returned(client):
    key = "sk-ant-test-1234567890abcd"
    s = client.put("/api/app/ai/settings", json={"provider": "anthropic", "apiKey": key}).json()
    assert s["hasKey"] and s["keyHint"] == "…abcd" and key not in json.dumps(s)
    stored = db.get_db().ai_settings.find_one({})
    assert key not in json.dumps(stored, default=str)


def test_tailor_without_key_is_400(client):
    r = client.post("/api/app/ai/tailor", json={"jobDescription": "Backend engineer, Python, FastAPI, MongoDB."})
    assert r.status_code == 400


def test_tailor_pins_facts_and_reports_invented_skill(client, monkeypatch):
    load_sample(client)
    client.put("/api/app/ai/settings", json={"provider": "openai", "apiKey": "sk-test-xyz9"})
    calls = []

    def fake(provider, key, model, system, messages):
        calls.append((provider, key, model))
        out = sample_resume()
        out["experience"].reverse()
        out["experience"][0]["end"] = "2030"
        out["skills"][0]["items"].append("Rust")
        return "Sure! ```json\n" + json.dumps({"resume": out, "notes": "Reordered."}) + "\n```"

    monkeypatch.setattr(ai, "call_model", fake)
    body = client.post("/api/app/ai/tailor", json={"jobDescription": "Backend engineer, Python, FastAPI, MongoDB."}).json()
    assert calls == [("openai", "sk-test-xyz9", "")]
    assert body["resume"]["experience"][0]["company"] == "HealthSutra"
    assert body["resume"]["experience"][0]["end"] == "Present"
    assert any("Rust" in e for e in body["errors"]) and body["notes"] == "Reordered."


def test_tailor_retries_once_on_invalid_json(client, monkeypatch):
    load_sample(client)
    client.put("/api/app/ai/settings", json={"provider": "anthropic", "apiKey": "k-0000"})
    replies = iter(["not json", json.dumps({"resume": sample_resume(), "notes": "ok"})])
    monkeypatch.setattr(ai, "call_model", lambda *a: next(replies))
    r = client.post("/api/app/ai/tailor", json={"jobDescription": "Backend engineer, Python, FastAPI, MongoDB."})
    assert r.status_code == 200 and r.json()["errors"] == []


def test_draft_bullets_drops_invented_numbers(client, monkeypatch):
    load_sample(client)
    client.put("/api/app/ai/settings", json={"provider": "anthropic", "apiKey": "k-1111"})
    monkeypatch.setattr(ai, "call_model", lambda *a: json.dumps({"bullets": [
        "Built a **LangGraph** control plane", "Served 10,000 users with 99.9% uptime"]}))
    out = client.post("/api/app/ai/draft-bullets", json={"slug": "bossman"}).json()
    assert out["bullets"] == ["Built a **LangGraph** control plane"]


def test_openai_json_mode_only_when_prompt_mentions_json(monkeypatch):
    from backend import ai
    sent = []

    class R:
        status_code = 200
        def json(self): return {"choices": [{"message": {"content": "ok"}}]}

    monkeypatch.setattr(ai.httpx, "post", lambda *a, **k: sent.append(k["json"]) or R())
    ai._call_openai("k", "m", "Reply with the single word: ok", [{"role": "user", "content": "ping"}])
    ai._call_openai("k", "m", "Return JSON only.", [{"role": "user", "content": "x"}])
    assert "response_format" not in sent[0]            # the case that failed for you
    assert sent[1]["response_format"] == {"type": "json_object"}
