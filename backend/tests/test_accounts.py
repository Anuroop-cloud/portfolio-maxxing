from backend import config, db
from backend.accounts import RESERVED
from .conftest import PASSWORD, signup


def test_signup_starts_with_blank_private_workspace(make_client):
    c = make_client()
    user = signup(c, "bob", name="Bob Ray")
    assert user["username"] == "bob" and user["hasPassword"]
    site = c.get("/api/app/site").json()
    assert site["content"]["person"]["name"] == "Bob Ray"
    assert site["content"]["projects"] == [] and site["published"] is False
    assert site["theme"] == "notes"
    # unpublished = invisible, same 404 as a missing user
    assert c.get("/api/public/u/bob").status_code == 404
    assert c.get("/api/public/u/nobody").status_code == 404


def test_session_cookie_flags(make_client):
    c = make_client()
    r = c.post("/api/auth/signup", json={"email": "x@example.com", "password": PASSWORD, "username": "xuser"})
    cookie = r.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie and "path=/api" in cookie


def test_signup_validation(make_client):
    c = make_client()
    bad = [
        {"email": "a@example.com", "password": "short", "username": "okname"},
        {"email": "not-an-email", "password": PASSWORD, "username": "okname"},
        {"email": "a@example.com", "password": PASSWORD, "username": "Bad_Name"},
        {"email": "a@example.com", "password": PASSWORD, "username": "-dash"},
        {"email": "a@example.com", "password": PASSWORD, "username": "ab"},
        {"email": "a@example.com", "password": PASSWORD, "username": "a--b"},
    ]
    for body in bad:
        assert c.post("/api/auth/signup", json=body).status_code == 422, body
    assert "admin" in RESERVED
    assert c.post("/api/auth/signup", json={"email": "a@example.com", "password": PASSWORD, "username": "admin"}).status_code == 409


def test_duplicate_email_and_username(make_client):
    a, b = make_client(), make_client()
    signup(a, "taken", "same@example.com")
    assert b.post("/api/auth/signup", json={"email": "SAME@example.com", "password": PASSWORD, "username": "other"}).status_code == 409
    assert b.post("/api/auth/signup", json={"email": "new@example.com", "password": PASSWORD, "username": "taken"}).status_code == 409
    assert b.get("/api/auth/username-available", params={"username": "taken"}).json()["available"] is False
    assert b.get("/api/auth/username-available", params={"username": "free-name"}).json()["available"] is True


def test_login_logout_and_lockout(make_client):
    a = make_client()
    signup(a, "carol", "carol@example.com")
    a.post("/api/auth/logout")
    assert a.get("/api/me").status_code == 401
    # unknown email and wrong password give the same answer
    r1 = a.post("/api/auth/login", json={"email": "ghost@example.com", "password": PASSWORD})
    r2 = a.post("/api/auth/login", json={"email": "carol@example.com", "password": "wrong-password"})
    assert r1.status_code == r2.status_code == 401 and r1.json() == r2.json()
    assert a.post("/api/auth/login", json={"email": "Carol@Example.com", "password": PASSWORD}).status_code == 200
    a.post("/api/auth/logout")
    for _ in range(config.LOGIN_MAX_FAILURES):
        a.post("/api/auth/login", json={"email": "carol@example.com", "password": "nope-nope-nope"})
    assert a.post("/api/auth/login", json={"email": "carol@example.com", "password": PASSWORD}).status_code == 429


def test_signup_rate_limited_per_ip(make_client):
    c = make_client()
    for i in range(config.SIGNUPS_PER_IP_PER_HOUR):
        signup(c, f"user{i}x")
    r = c.post("/api/auth/signup", json={"email": "z@example.com", "password": PASSWORD, "username": "zzz"})
    assert r.status_code == 429


def test_cross_origin_write_blocked(client):
    site = client.get("/api/app/site").json()
    assert client.put("/api/app/site", json=site, headers={"origin": "https://evil.example"}).status_code == 403
    assert client.put("/api/app/site", json=site, headers={"origin": "http://testserver"}).status_code == 200
    # behind a proxy the public host arrives as X-Forwarded-Host
    assert client.put("/api/app/site", json=site, headers={"origin": "http://localhost:5173",
                                                           "x-forwarded-host": "localhost:5173"}).status_code == 200


def test_change_username_and_password(client, make_client):
    assert client.put("/api/app/account/username", json={"username": "alice-new"}).json()["username"] == "alice-new"
    other = make_client()
    signup(other, "dave")
    assert other.put("/api/app/account/username", json={"username": "alice-new"}).status_code == 409
    assert client.put("/api/app/account/password", json={"current": "wrong", "new": "another long pass"}).status_code == 400
    assert client.put("/api/app/account/password", json={"current": PASSWORD, "new": "another long pass"}).status_code == 200
    assert client.get("/api/me").status_code == 200  # still signed in on this device


def test_publish_requires_username_and_then_is_public(client):
    site = client.get("/api/app/site").json()
    site["published"] = True
    site["content"]["person"]["phone"] = "+91 99999 00000"
    assert client.put("/api/app/site", json=site).status_code == 200
    pub = client.get("/api/public/u/alice").json()
    assert pub["content"]["person"]["name"] == "Alice Doe"
    assert pub["content"]["person"]["phone"] == ""        # hidden unless showPhone
    assert client.get("/api/public/u/ALICE").status_code == 200


def test_delete_account_removes_everything(client):
    client.put("/api/app/resume", json=client.get("/api/app/resume").json())
    client.post("/api/app/links", json={"label": "Acme"})
    me = client.get("/api/me").json()
    assert client.request("DELETE", "/api/app/account", json={"confirm": "wrong"}).status_code == 400
    assert client.request("DELETE", "/api/app/account", json={"confirm": "alice"}).status_code == 200
    d = db.get_db()
    for name in db.USER_COLLECTIONS:
        assert d[name].count_documents({"owner_id": me["id"]}) == 0, name
    assert d.users.count_documents({"email": "alice@example.com"}) == 0
    assert client.get("/api/me").status_code == 401


def test_google_callback_links_and_blocks_preaccount_hijack(make_client, monkeypatch):
    from backend import accounts
    monkeypatch.setattr(config, "GOOGLE_CLIENT_ID", "gid")
    monkeypatch.setattr(config, "GOOGLE_CLIENT_SECRET", "gsecret")
    attacker = make_client()
    signup(attacker, "victim-name", "victim@gmail.com")        # attacker registers the victim's email first
    assert attacker.get("/api/me").status_code == 200

    victim = make_client()
    start = victim.get("/api/auth/google/start", follow_redirects=False)
    assert start.status_code == 302 and "accounts.google.com" in start.headers["location"]
    state = start.headers["location"].split("state=")[1].split("&")[0]
    monkeypatch.setattr(accounts, "google_exchange", lambda code, uri: {
        "sub": "g-123", "email": "victim@gmail.com", "email_verified": True, "name": "Victim"})
    # a forged state is refused
    bad = attacker.get("/api/auth/google/callback", params={"code": "c", "state": state}, follow_redirects=False)
    assert bad.headers["location"].startswith("/login?error")
    ok = victim.get("/api/auth/google/callback", params={"code": "c", "state": state}, follow_redirects=False)
    assert ok.status_code == 302 and ok.headers["location"] == "/app"
    assert victim.get("/api/me").json()["google"] is True
    # the attacker's password and sessions are gone
    assert attacker.get("/api/me").status_code == 401
    assert attacker.post("/api/auth/login", json={"email": "victim@gmail.com", "password": PASSWORD}).status_code == 401


def test_google_creates_account_without_username(make_client, monkeypatch):
    from backend import accounts
    monkeypatch.setattr(config, "GOOGLE_CLIENT_ID", "gid")
    monkeypatch.setattr(config, "GOOGLE_CLIENT_SECRET", "gsecret")
    c = make_client()
    state = c.get("/api/auth/google/start", follow_redirects=False).headers["location"].split("state=")[1].split("&")[0]
    monkeypatch.setattr(accounts, "google_exchange", lambda code, uri: {
        "sub": "g-9", "email": "new@gmail.com", "email_verified": True, "name": "New Person"})
    c.get("/api/auth/google/callback", params={"code": "c", "state": state}, follow_redirects=False)
    me = c.get("/api/me").json()
    assert me["username"] == "" and me["hasPassword"] is False and me["name"] == "New Person"


def test_password_rules_are_length_based_not_composition(make_client):
    c = make_client()
    ok = c.post("/api/auth/signup", json={"email": "p@example.com", "password": "tea tiger", "username": "pwok"})
    assert ok.status_code == 200, ok.text          # 9 chars, no digits/symbols: allowed
    for pw in ["seven77", "password1", "12345678", "aaaaaaaa", "pwuser", "pw@example.com"]:
        r = c.post("/api/auth/signup", json={"email": "pw@example.com", "password": pw, "username": "pwuser"})
        assert r.status_code == 422, pw
    r = c.post("/api/auth/signup", json={"email": "q@example.com", "password": "qwertyuiop", "username": "pwq"})
    assert "too common" in r.text


def test_validation_errors_never_echo_the_password(make_client):
    r = make_client().post("/api/auth/signup", json={"email": "e@example.com", "password": "hunter2", "username": "echo"})
    assert r.status_code == 422 and "hunter2" not in r.text
