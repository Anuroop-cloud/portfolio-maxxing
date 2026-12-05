"""Resume entries follow Profile (and role resumes follow the master) field by field, except fields you
changed on that resume. See backend/links.py."""
from backend.db import get_db
from backend.tests.conftest import sample_resume


def _site(client, projects=None, experience=None):
    site = client.get("/api/app/site").json()
    if projects is not None:
        site["content"]["projects"] = projects
    if experience is not None:
        site["content"]["experience"] = experience
    assert client.put("/api/app/site", json=site).status_code == 200
    return client.get("/api/app/site").json()


def _proj(slug, title, highlights, repo="", stack=("Python",)):
    return {"slug": slug, "title": title, "tagline": "", "stack": list(stack), "highlights": highlights, "role": "",
            "repo": repo, "live": "", "featured": True, "category": "", "groups": [], "hidden": False, "evidence": [],
            "source": "manual"}


def _exp(company, role, start, end, highlights, id=""):
    return {"id": id, "company": company, "role": role, "type": "", "location": "Remote", "start": start, "end": end,
            "highlights": highlights}


def _setup(client):
    """Profile with one project and one job, both on the master and on a role resume."""
    r = sample_resume()
    r["projects"], r["experience"] = [], []
    assert client.put("/api/app/resume", json=r).status_code == 200
    site = _site(client, projects=[_proj("pm", "Portfolio Maxxing", ["Built X"], repo="https://github.com/a/pm")],
                 experience=[_exp("DataAnnotation", "AI Coding Evaluator", "MONTH 2026", "Present", ["Evaluated code"])])
    eid = site["content"]["experience"][0]["id"]
    assert eid, "Profile experience gets a stable id"
    client.post("/api/app/resume/master/projects", json={"slug": "pm"})
    m = client.get("/api/app/resume").json()
    m["experience"] = [{"company": "DataAnnotation", "role": "AI Coding Evaluator", "location": "Remote", "start": "MONTH 2026",
                        "end": "Present", "bullets": ["Evaluated code"], "ref": eid, "own": []}]
    m = client.put("/api/app/resume", json=m).json()["resume"]
    vid = client.post("/api/app/resume/versions", json={"title": "AI", "role": "ai-engineer", "resume": m}).json()["id"]
    return eid, vid


def _ver(client, vid):
    return client.get(f"/api/app/resume/versions/{vid}").json()


def test_profile_fact_edits_reach_master_and_role(client):
    eid, vid = _setup(client)
    _site(client, projects=[_proj("pm", "Portfolio Maxxing", ["Built X", "Added Y"], repo="https://github.com/a/new")],
          experience=[_exp("DataAnnotation", "AI Coding Evaluator", "Oct 2026", "Present", ["Evaluated code"], id=eid)])
    m = client.get("/api/app/resume").json()
    assert m["experience"][0]["start"] == "Oct 2026"
    assert m["projects"][0]["link"] == "https://github.com/a/new" and m["projects"][0]["bullets"] == ["Built X", "Added Y"]
    r = _ver(client, vid)["resume"]
    assert r["experience"][0]["start"] == "Oct 2026" and r["projects"][0]["link"] == "https://github.com/a/new"


def test_fields_edited_on_a_resume_stay_and_the_rest_still_follow(client):
    eid, vid = _setup(client)
    v = _ver(client, vid)
    v["resume"]["experience"][0].update(role="Backend Intern", own=["role"])           # reworded on the role only
    assert client.put(f"/api/app/resume/versions/{vid}", json={k: v[k] for k in ("title", "company", "jobDescription", "role", "resume")}).status_code == 200
    m = client.get("/api/app/resume").json()
    m["projects"][0].update(bullets=["My master wording"], own=["bullets"])          # reworded on the master
    client.put("/api/app/resume", json=m)
    _site(client, projects=[_proj("pm", "Portfolio Maxxing", ["Profile v2"], repo="https://github.com/a/v2")],
          experience=[_exp("DataAnnotation", "AI Coding Evaluator", "Oct 2026", "Dec 2026", ["Evaluated code"], id=eid)])
    m = client.get("/api/app/resume").json()
    assert m["projects"][0]["bullets"] == ["My master wording"] and m["projects"][0]["link"] == "https://github.com/a/v2"
    r = _ver(client, vid)["resume"]
    assert r["experience"][0]["role"] == "Backend Intern" and r["experience"][0]["end"] == "Dec 2026"
    assert r["projects"][0]["bullets"] == ["My master wording"]                       # role follows the master


def test_setting_a_field_back_to_the_source_makes_it_follow_again(client):
    eid, vid = _setup(client)
    m = client.get("/api/app/resume").json()
    m["experience"][0].update(start="Jan 2026", own=["start"])
    m = client.put("/api/app/resume", json=m).json()["resume"]
    assert m["experience"][0]["own"] == ["start"]
    m["experience"][0].update(start="MONTH 2026")                                       # typed the Profile value again
    m = client.put("/api/app/resume", json=m).json()["resume"]
    assert m["experience"][0]["own"] == []
    _site(client, experience=[_exp("DataAnnotation", "AI Coding Evaluator", "Oct 2026", "Present", ["Evaluated code"], id=eid)])
    assert client.get("/api/app/resume").json()["experience"][0]["start"] == "Oct 2026"


def test_stale_values_sent_without_own_do_not_freeze_fields(client):
    """A tab opened before a Profile edit sends old values for fields it never touched. They aren't `own`,
    so the server reads them from Profile instead of storing the stale copy."""
    eid, vid = _setup(client)
    stale = client.get("/api/app/resume").json()
    _site(client, experience=[_exp("DataAnnotation", "AI Coding Evaluator", "Oct 2026", "Present", ["Evaluated code"], id=eid)])
    saved = client.put("/api/app/resume", json=stale).json()["resume"]
    assert saved["experience"][0]["start"] == "Oct 2026"


def test_old_data_is_linked_on_first_load(client):
    """Data from before linking: no refs, no ids. Facts follow Profile (that's the bug in the screenshot:
    Profile dates and links changed, the resume didn't); bullets that differ stay as the resume's wording.
    A role resume keeps only what it changed relative to the OLD master copy."""
    r = sample_resume()
    r["projects"] = [{"name": "Portfolio Maxxing — old tagline", "stack": "Python", "link": "", "bullets": ["Resume wording"]}]
    r["experience"] = [{"company": "DataAnnotation", "role": "AI Coding Evaluator", "location": "Remote", "start": "MONTH 2026",
                        "end": "Present", "bullets": ["Evaluated code"]}]
    db = get_db()
    owner = db.users.find_one({})["_id"].__str__()
    db.resumes.update_one({"owner_id": owner}, {"$set": {"resume": r}}, upsert=True)
    role = {**r, "experience": [{**r["experience"][0], "bullets": ["Role-only wording"]}]}
    db.resume_versions.insert_one({"owner_id": owner, "title": "Old", "company": "", "jobDescription": "", "role": "",
                                   "resume": role, "created_at": __import__("datetime").datetime.now()})
    site = client.get("/api/app/site").json()
    site["content"]["projects"] = [_proj("pm", "Portfolio Maxxing", ["Built X"], repo="https://github.com/a/pm")]
    site["content"]["experience"] = [_exp("DataAnnotation", "AI Coding Evaluator", "Oct 2026", "Present", ["Evaluated code"])]
    db.sites.update_one({"owner_id": owner}, {"$set": {"content": site["content"]}})   # no ids, as old data had
    m = client.get("/api/app/resume").json()
    assert m["projects"][0]["ref"] == "pm" and m["projects"][0]["link"] == "https://github.com/a/pm"
    assert m["projects"][0]["name"] == "Portfolio Maxxing" and m["projects"][0]["bullets"] == ["Resume wording"]
    assert m["experience"][0]["start"] == "Oct 2026" and m["experience"][0]["ref"]
    vid = str(db.resume_versions.find_one({"title": "Old"})["_id"])
    v = _ver(client, vid)["resume"]
    assert v["experience"][0]["start"] == "Oct 2026"                    # untouched there: follows
    assert v["experience"][0]["bullets"] == ["Role-only wording"]       # changed there: kept
    assert v["experience"][0]["own"] == ["bullets"]


def test_role_resume_can_reword_a_linked_entry_but_not_invent_one(client):
    eid, vid = _setup(client)
    v = _ver(client, vid)
    body = {k: v[k] for k in ("title", "company", "jobDescription", "role", "resume")}
    body["resume"]["projects"][0].update(name="Proofolio — renamed here", own=["name"])
    assert client.put(f"/api/app/resume/versions/{vid}", json=body).status_code == 200   # linked by ref: allowed
    body["resume"]["projects"].append({"name": "Made up", "stack": "", "link": "", "bullets": ["x"], "ref": "", "own": []})
    assert client.put(f"/api/app/resume/versions/{vid}", json=body).status_code == 422


def test_role_skills_follow_master_in_role_order(client):
    eid, vid = _setup(client)
    m = client.get("/api/app/resume").json()
    m["skills"] = [{"label": "Languages", "items": ["Python", "Go"]}]
    client.put("/api/app/resume", json=m)
    v = _ver(client, vid)
    v["resume"]["skills"] = [{"label": "Languages", "items": ["Go", "Python"]}]
    client.put(f"/api/app/resume/versions/{vid}", json={k: v[k] for k in ("title", "company", "jobDescription", "role", "resume")})
    m["skills"] = [{"label": "Languages", "items": ["Python", "Go", "Rust"]}]
    client.put("/api/app/resume", json=m)
    assert _ver(client, vid)["resume"]["skills"][0]["items"] == ["Go", "Python", "Rust"]


def test_header_follows_profile_name_and_email(client):
    _setup(client)
    site = client.get("/api/app/site").json()
    site["content"]["person"]["email"] = "new@example.com"
    client.put("/api/app/site", json=site)
    assert client.get("/api/app/resume").json()["header"]["email"] == "new@example.com"


def test_other_users_profile_never_links_into_my_resume(client, make_client):
    from backend.tests.conftest import signup
    _setup(client)
    bob = make_client(); signup(bob, "bob")
    _site(bob, projects=[_proj("pm", "Portfolio Maxxing", ["Bob's bullet"], repo="https://github.com/bob/pm")])
    assert client.get("/api/app/resume").json()["projects"][0]["bullets"] == ["Built X"]
