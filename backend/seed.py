"""Create (or refresh) an account pre-filled with the shipped content in shared/*.json and publish it.
Used once to move the original single-owner portfolio onto the platform.

    python -m backend.seed --email you@example.com --username anuroop-cloud
The password is read with getpass (not echoed, not in shell history).
"""
import argparse
import getpass
import json

from . import config
from .content import save_resume, save_site
from .db import get_db, utcnow
from .schemas import PortfolioContent, Resume, SiteSettings
from .security import hash_password


def seed(email: str, username: str, password: str, publish: bool = True) -> str:
    db = get_db()
    email = email.strip().lower()
    user = db.users.find_one({"email": email})
    if user:
        owner = str(user["_id"])
        db.users.update_one({"_id": user["_id"]}, {"$set": {"username": username}})
    else:
        owner = str(db.users.insert_one({
            "email": email, "username": username, "name": "", "password_hash": hash_password(password),
            "google_sub": None, "email_verified": False, "plan": "free", "created_at": utcnow()}).inserted_id)
    content = PortfolioContent.model_validate(json.loads((config.SHARED_DIR / "portfolio.json").read_text("utf-8")))
    resume = Resume.model_validate(json.loads((config.SHARED_DIR / "resume.json").read_text("utf-8")))
    db.users.update_one({"_id": db.users.find_one({"email": email})["_id"]}, {"$set": {"name": content.person.name}})
    save_site(owner, SiteSettings(content=content, theme="notes", published=publish))
    save_resume(owner, resume)
    return owner


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--email", required=True)
    ap.add_argument("--username", required=True)
    ap.add_argument("--draft", action="store_true", help="don't publish")
    a = ap.parse_args()
    pw = getpass.getpass("Password (min 10 chars): ")
    if len(pw) < 10:
        raise SystemExit("Password too short.")
    print("Seeded user", seed(a.email, a.username, pw, publish=not a.draft))
