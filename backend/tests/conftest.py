"""Shared fixtures: in-memory MongoDB (mongomock), fresh per test. No network: AI and GitHub are mocked."""
import json

import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient

from backend import config, db

PASSWORD = "correct horse battery staple"


@pytest.fixture()
def app(monkeypatch):
    monkeypatch.setattr(config, "MONGODB_URI", "")
    monkeypatch.setattr(config, "MONGO_MOCK", True)
    monkeypatch.setattr(config, "APP_SECRET", Fernet.generate_key().decode())
    monkeypatch.setattr(config, "SIGNUPS_OPEN", True)
    db.reset_for_tests()
    from backend.main import app as fastapi_app
    yield fastapi_app
    db.reset_for_tests()


@pytest.fixture()
def make_client(app):
    clients = []

    def _make() -> TestClient:
        c = TestClient(app, base_url="http://testserver")
        c.__enter__()
        clients.append(c)
        return c
    yield _make
    for c in clients:
        c.__exit__(None, None, None)


def signup(c: TestClient, username: str, email: str | None = None, name: str = "Test User") -> dict:
    r = c.post("/api/auth/signup", json={"email": email or f"{username}@example.com", "password": PASSWORD,
                                         "username": username, "name": name})
    assert r.status_code == 200, r.text
    return r.json()["user"]


@pytest.fixture()
def client(make_client):
    """A signed-in user, 'alice'."""
    c = make_client()
    signup(c, "alice", name="Alice Doe")
    return c


def sample_resume() -> dict:
    return json.loads((config.SHARED_DIR / "resume.json").read_text())


def sample_content() -> dict:
    return json.loads((config.SHARED_DIR / "portfolio.json").read_text())


def load_sample(c: TestClient) -> None:
    """Fill the signed-in user's workspace with the sample content + resume."""
    site = c.get("/api/app/site").json()
    site["content"] = sample_content()
    assert c.put("/api/app/site", json=site).status_code == 200
    assert c.put("/api/app/resume", json=sample_resume()).status_code == 200
