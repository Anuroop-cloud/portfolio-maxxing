import io
import os
import zipfile

import pytest

from backend.importers import github as gh
from backend.importers.linkedin import parse_linkedin_zip
from backend.importers.resume_pdf import parse_resume_pdf
from .conftest import load_sample


def _make_pdf() -> bytes:
    """A resume in a different style than ours: Helvetica, 'Work Experience', role-first headers, '-' bullets."""
    from reportlab.lib.pagesizes import letter
    from reportlab.pdfgen import canvas
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=letter)
    y = 750

    def line(text, x=50, font="Helvetica", size=10, right=None):
        nonlocal y
        c.setFont(font, size)
        c.drawString(x, y, text)
        if right:
            c.drawRightString(560, y, right)
        y -= size + 6
    line("Priya Sharma", font="Helvetica-Bold", size=20)
    line("priya.sharma@example.com | +91 98765 43210 | github.com/priyas")
    line("Bengaluru, Karnataka")
    line("WORK EXPERIENCE", font="Helvetica-Bold", size=12)
    line("Acme Robotics", font="Helvetica-Bold", right="Jun 2024 - Present")
    line("Backend Developer Intern", font="Helvetica-Oblique", right="Remote")
    line("•  Built a FastAPI service for fleet telemetry ingestion", x=60)
    line("•  Cut p95 query latency with PostgreSQL indexes and Redis", x=60)
    line("caching for dashboard reads", x=70)
    line("PROJECTS", font="Helvetica-Bold", size=12)
    line("ChatDocs | Python, LangChain, FAISS", font="Helvetica-Bold", right="2025")
    line("•  Retrieval-augmented QA over PDFs with citations", x=60)
    line("EDUCATION", font="Helvetica-Bold", size=12)
    line("PES University", font="Helvetica-Bold", right="Bengaluru, Karnataka")
    line("B.E. in Computer Science, CGPA 9.1", right="2021 - 2025")
    line("SKILLS", font="Helvetica-Bold", size=12)
    line("Languages: Python, Go, SQL")
    line("Tools: Docker, Git, AWS")
    c.save()
    return buf.getvalue()


def test_pdf_parser_on_generated_resume():
    out = parse_resume_pdf(_make_pdf())
    r = out["resume"]
    assert r["header"]["name"] == "Priya Sharma"
    assert r["header"]["email"] == "priya.sharma@example.com"
    assert r["header"]["phone"].startswith("+91 98765")
    exp = r["experience"][0]
    assert (exp["company"], exp["role"], exp["start"], exp["end"], exp["location"]) == \
        ("Acme Robotics", "Backend Developer Intern", "Jun 2024", "Present", "Remote")
    assert len(exp["bullets"]) == 2 and exp["bullets"][1].endswith("caching for dashboard reads")
    assert r["projects"][0]["name"] == "ChatDocs" and r["projects"][0]["stack"] == "Python, LangChain, FAISS"
    assert r["education"][0]["school"] == "PES University" and r["education"][0]["end"] == "2025"
    assert {g["label"] for g in r["skills"]} == {"Languages", "Tools"}
    assert out["confidence"] >= 0.85


@pytest.mark.skipif(not os.getenv("RESUME_PDF"), reason="set RESUME_PDF=/path/to/your.pdf to test your own")
def test_pdf_parser_on_real_resume():
    out = parse_resume_pdf(open(os.environ["RESUME_PDF"], "rb").read())
    assert out["confidence"] >= 0.85, out["warnings"]


def test_pdf_parser_rejects_non_pdf(client):
    assert client.post("/api/app/import/resume-pdf", content=b"hello").status_code == 400


def test_pdf_import_then_apply_fills_resume_and_profile(client):
    parsed = client.post("/api/app/import/resume-pdf", content=_make_pdf()).json()
    r = client.post("/api/app/import/apply", json={"resume": parsed["resume"], "mode": "merge", "alsoProfile": True})
    assert r.status_code == 200
    assert client.get("/api/app/resume").json()["experience"][0]["company"] == "Acme Robotics"
    site = client.get("/api/app/site").json()["content"]
    assert site["projects"][0]["title"] == "ChatDocs" and site["experience"][0]["company"] == "Acme Robotics"
    # applying twice doesn't duplicate
    client.post("/api/app/import/apply", json={"resume": parsed["resume"], "mode": "merge", "alsoProfile": True})
    assert len(client.get("/api/app/resume").json()["experience"]) == 1


def _linkedin_zip(extra: dict | None = None) -> bytes:
    files = {
        "Profile.csv": "First Name,Last Name,Headline,Geo Location,Websites\nPriya,Sharma,Backend engineer,Bengaluru,[PORTFOLIO:https://priya.dev]\n",
        "Positions.csv": "Company Name,Title,Description,Location,Started On,Finished On\n"
                         "Acme Robotics,Backend Intern,\"Built telemetry API\nAdded Redis cache\",Remote,Jun 2024,\n",
        "Education.csv": "School Name,Start Date,End Date,Notes,Degree Name,Activities\nPES University,2021,2025,,B.E.,\n",
        "Skills.csv": "Name\nPython\nFastAPI\n",
        "Email Addresses.csv": "Email Address,Confirmed,Primary,Updated On\npriya@example.com,Yes,Yes,\n",
        "messages.csv": "should,be,ignored\n",
    }
    files.update(extra or {})
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for name, text in files.items():
            z.writestr(f"Basic_LinkedInDataExport/{name}", text)
    return buf.getvalue()


def test_linkedin_zip():
    out = parse_linkedin_zip(_linkedin_zip())
    r = out["resume"]
    assert r["header"]["name"] == "Priya Sharma" and r["header"]["email"] == "priya@example.com"
    assert r["experience"][0]["bullets"] == ["Built telemetry API", "Added Redis cache"]
    assert r["experience"][0]["end"] == "Present"
    assert r["skills"][0]["items"] == ["Python", "FastAPI"]
    assert r["header"]["links"][0]["url"] == "https://priya.dev"
    assert "messages" not in out["files"]


def test_linkedin_zip_bomb_and_garbage(client):
    huge = _linkedin_zip({"Positions.csv": "Company Name,Title\n" + ("A,B\n" * 900_000)})
    out = parse_linkedin_zip(huge)   # oversized file skipped, others still parsed
    assert out["sections"]["experience"] == 0
    assert client.post("/api/app/import/linkedin", content=b"not a zip").status_code == 400


class FakeGitHub(gh.GitHubClient):
    def __init__(self):
        super().__init__("")
        self.calls = []

    def fetch(self, path, params=None, raw=False):
        self.calls.append(path)
        if path == "/users/octo/repos":
            return [{"full_name": "octo/agent-os", "name": "agent-os", "description": "Multi-agent runtime",
                     "html_url": "https://github.com/octo/agent-os", "homepage": "https://agent-os.dev",
                     "language": "Python", "stargazers_count": 42, "pushed_at": "2026-11-20T10:00:00Z", "topics": ["llm"]}]
        if path == "/repos/octo/agent-os":
            return {"name": "agent-os", "description": "Multi-agent runtime", "html_url": "https://github.com/octo/agent-os",
                    "homepage": "https://agent-os.dev", "stargazers_count": 42, "pushed_at": "2026-11-20T10:00:00Z",
                    "topics": ["llm", "agents"]}
        if path.endswith("/readme"):
            return ("# Agent OS\n![badge](x)\nA supervisor runtime that restarts crashed LangGraph agents.\n\n"
                    "## Features\n- Restart budgets with exponential backoff\n- Deadlock detection via wait-for graphs\n")
        if path.endswith("/languages"):
            return {"Python": 9000, "Dockerfile": 100}
        if path.endswith("/commits"):
            assert params["author"] == "octo"
            return [{"commit": {"message": f"fix {i}"}} for i in range(57)]
        return None


def test_readme_summary():
    tag, hl = gh.readme_summary("# T\n[![b](x)](y)\nRuns `fast` jobs. More text here for length.\n## Features\n- Does the first thing well\n- Second feature here\n")
    assert tag.startswith("Runs fast jobs.") and hl == ["Does the first thing well", "Second feature here"]


def test_github_import_creates_projects_with_evidence(client, monkeypatch):
    load_sample(client)
    fake = FakeGitHub()
    monkeypatch.setattr(gh, "GitHubClient", lambda token="": fake)
    listed = client.post("/api/app/github/repos", json={"username": "octo"}).json()
    assert listed["repos"][0]["fullName"] == "octo/agent-os" and listed["repos"][0]["imported"] is False
    r = client.post("/api/app/github/import", json={"username": "octo", "repos": ["octo/agent-os"], "category": "AI agents"}).json()
    assert r["added"] == ["agent-os"]
    site = client.get("/api/app/site").json()["content"]
    p = next(x for x in site["projects"] if x["slug"] == "agent-os")
    assert p["signals"]["commits"] == 57 and p["signals"]["stars"] == 42
    assert {"label": "57 commits by me", "href": "https://github.com/octo/agent-os/commits?author=octo"} in p["evidence"]
    assert p["live"] == "https://agent-os.dev" and p["category"] == "AI agents" and "AI agents" in site["categories"]
    assert p["highlights"][0] == "Restart budgets with exponential backoff"
    # re-import refreshes evidence, doesn't duplicate
    r2 = client.post("/api/app/github/import", json={"username": "octo", "repos": ["octo/agent-os"]}).json()
    assert r2["added"] == [] and r2["updated"] == ["agent-os"]
    # the agent noticed strong new work that isn't on the resume
    assert any("Agent Os" in n["title"] or "agent" in n["title"].lower() for n in client.get("/api/app/inbox").json())


def test_github_bad_repo_name(client, monkeypatch):
    monkeypatch.setattr(gh, "GitHubClient", lambda token="": FakeGitHub())
    r = client.post("/api/app/github/import", json={"username": "octo", "repos": ["../../etc/passwd"]})
    assert r.status_code == 422


def test_github_oauth_state_bound_to_user(client, make_client, monkeypatch):
    from backend import config, main
    monkeypatch.setattr(config, "GITHUB_CLIENT_ID", "id")
    monkeypatch.setattr(config, "GITHUB_CLIENT_SECRET", "secret")
    monkeypatch.setattr(main, "github_exchange", lambda code: ("gho_token", "alice-gh"))
    start = client.get("/api/app/github/connect", follow_redirects=False)
    state = start.headers["location"].split("state=")[1].split("&")[0]
    # another browser can't complete it (no matching cookie)
    other = make_client()
    assert "error" in other.get("/api/auth/github/callback", params={"code": "c", "state": state}, follow_redirects=False).headers["location"]
    # state was single-use and is now gone; start again in the right browser
    state = client.get("/api/app/github/connect", follow_redirects=False).headers["location"].split("state=")[1].split("&")[0]
    ok = client.get("/api/auth/github/callback", params={"code": "c", "state": state}, follow_redirects=False)
    assert ok.headers["location"] == "/app/imports?github=connected"
    me = client.get("/api/me").json()
    assert me["github"] == {"login": "alice-gh", "connected": True, "username": "alice-gh"}


def test_github_import_attaches_to_project_from_resume(client, monkeypatch):
    load_sample(client)          # has a "BOSSman" project imported from the resume
    fake = FakeGitHub()
    orig = fake.fetch

    def fetch(path, params=None, raw=False):
        out = orig(path.replace("octo/BOSSman", "octo/agent-os"), params, raw)
        if isinstance(out, dict) and "name" in out:   # the repo itself is called BOSSman
            out = {**out, "name": "BOSSman", "html_url": "https://github.com/octo/BOSSman", "homepage": ""}
        return out
    fake.fetch = fetch
    monkeypatch.setattr(gh, "GitHubClient", lambda token="": fake)
    before = len(client.get("/api/app/site").json()["content"]["projects"])
    r = client.post("/api/app/github/import", json={"username": "octo", "repos": ["octo/BOSSman"]}).json()
    site = client.get("/api/app/site").json()["content"]
    assert len(site["projects"]) == before and r["updated"] == ["bossman"]
    boss = next(p for p in site["projects"] if p["slug"] == "bossman")
    assert boss["signals"]["commits"] == 57 and boss["source"] == "github"


class QuotaGitHub(FakeGitHub):
    """Behaves like GitHub with `left` requests remaining this hour."""
    def __init__(self, left):
        super().__init__()
        self.left = left

    def fetch(self, path, params=None, raw=False):
        if self.left <= 0:
            from fastapi import HTTPException
            raise HTTPException(429, "GitHub rate limit reached.")
        self.left -= 1
        self.remaining = self.left
        if path.startswith("/repos/octo/r"):   # r1, r2, ... all reuse agent-os's fixtures
            path = "/repos/octo/agent-os" + path[len("/repos/octo/r") + 1:]
        if path == "/users/octo":
            return {"login": "octo", "name": "Octo", "avatar_url": "https://a/x.png", "html_url": "https://github.com/octo",
                    "followers": 3, "public_repos": 5, "created_at": "2020-01-02T00:00:00Z"}
        if path == "/users/octo/repos":
            return [{"full_name": f"octo/r{i}", "name": f"r{i}", "description": "", "html_url": f"https://github.com/octo/r{i}",
                     "homepage": "", "language": "Python", "stargazers_count": i, "pushed_at": "2026-11-20T10:00:00Z",
                     "topics": []} for i in range(1, 6)]
        return super().fetch(path, params, raw)


def test_github_import_saves_partial_progress_and_uses_listing(client, monkeypatch):
    fake = QuotaGitHub(left=9)   # list(1) + profile(1) leaves 7: enough for 2 repos at 3 requests each
    monkeypatch.setattr(gh, "GitHubClient", lambda token="": fake)
    listed = client.post("/api/app/github/repos", json={"username": "octo"}).json()
    assert len(listed["repos"]) == 5
    assert client.get("/api/app/preview").json()["github"]["stars"] == 15   # profile snapshot from the listing
    r = client.post("/api/app/github/import", json={"username": "octo", "repos": [f"octo/r{i}" for i in range(1, 6)]}).json()
    assert r["added"] == ["r1", "r2"] and r["stopped"] == "rate"     # 7 left: r1 (3), r2 (3), then 1 < 4 → stop cleanly
    assert [s["repo"] for s in r["skipped"]] == ["octo/r3", "octo/r4", "octo/r5"]
    assert not any(c == "/repos/octo/r1" for c in fake.calls)       # metadata came from the listing
    titles = [p["slug"] for p in client.get("/api/app/site").json()["content"]["projects"]]
    assert "r1" in titles                                            # the partial import was saved


def test_github_details_are_cached_between_imports(client, monkeypatch):
    fake = FakeGitHub()
    monkeypatch.setattr(gh, "GitHubClient", lambda token="": fake)
    client.post("/api/app/github/import", json={"username": "octo", "repos": ["octo/agent-os"]})
    n = len(fake.calls)
    client.post("/api/app/github/import", json={"username": "octo", "repos": ["octo/agent-os"]})
    assert len(fake.calls) == n                                      # second import: zero GitHub requests


def test_signals_cannot_be_forged_from_the_browser(client, monkeypatch):
    fake = FakeGitHub()
    monkeypatch.setattr(gh, "GitHubClient", lambda token="": fake)
    client.post("/api/app/github/import", json={"username": "octo", "repos": ["octo/agent-os"]})
    site = client.get("/api/app/site").json()
    p = next(x for x in site["content"]["projects"] if x["slug"] == "agent-os")
    p["signals"]["commits"] = 9999
    p["title"] = "Agent OS (renamed)"
    site["content"]["projects"].append({**p, "slug": "fake", "repo": "", "signals": {**p["signals"], "stars": 5000}})
    assert client.put("/api/app/site", json=site).status_code == 200
    saved = {x["slug"]: x for x in client.get("/api/app/site").json()["content"]["projects"]}
    assert saved["agent-os"]["signals"]["commits"] == 57 and saved["agent-os"]["title"] == "Agent OS (renamed)"
    assert saved["fake"]["signals"]["stars"] == 0
