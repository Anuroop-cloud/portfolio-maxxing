"""MongoDB access. One client per process (reused across warm serverless invocations).

Tenancy rule: every per-user document has `owner_id` (= str(user _id)) and every query a route
makes includes it. Lookups by an id the client supplies always add `owner_id` too, so guessing
another user's document id returns 404, not their data."""
from datetime import datetime, timezone

from fastapi import HTTPException

from . import config

_client = None
_indexes_ready = False


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)  # Mongo stores naive UTC


def iso(dt: datetime | None) -> str:
    return dt.isoformat() + "Z" if dt else ""


def _make_client():
    if config.MONGODB_URI:
        from pymongo import MongoClient
        return MongoClient(config.MONGODB_URI, serverSelectionTimeoutMS=4000, tz_aware=False)
    if config.MONGO_MOCK:
        import mongomock
        return mongomock.MongoClient()
    raise HTTPException(503, "Database is not configured (set MONGODB_URI).")


def get_db():
    global _client, _indexes_ready
    if _client is None:
        _client = _make_client()
    db = _client[config.MONGO_DB_NAME]
    if not _indexes_ready:
        db.users.create_index("email", unique=True)
        # partial (not sparse) so many users can have no username / no Google account yet
        db.users.create_index("username", unique=True, partialFilterExpression={"username": {"$type": "string"}})
        db.users.create_index("google_sub", unique=True, partialFilterExpression={"google_sub": {"$type": "string"}})
        # TTL indexes: MongoDB deletes expired sessions / old rate events / old link views on its own.
        db.sessions.create_index("expires_at", expireAfterSeconds=0)
        db.sessions.create_index("owner_id")
        db.rate_events.create_index("at", expireAfterSeconds=24 * 3600)
        db.rate_events.create_index([("bucket", 1), ("key", 1), ("at", -1)])
        db.sites.create_index("owner_id", unique=True)
        db.resumes.create_index("owner_id", unique=True)
        db.resume_versions.create_index([("owner_id", 1), ("created_at", -1)])
        db.notifications.create_index([("owner_id", 1), ("status", 1), ("created_at", -1)])
        db.notifications.create_index([("owner_id", 1), ("key", 1)], unique=True)
        db.share_links.create_index("owner_id")
        db.link_views.create_index("at", expireAfterSeconds=config.LINK_VIEW_RETENTION_DAYS * 24 * 3600)
        db.link_views.create_index([("token", 1), ("at", -1)])
        db.oauth_states.create_index("expires_at", expireAfterSeconds=0)
        db.ai_cache.create_index("at", expireAfterSeconds=7 * 24 * 3600)   # same resume + same ask = no second bill
        db.ai_cache.create_index([("owner_id", 1), ("key", 1)])
        db.github_repos.create_index([("owner_id", 1), ("full_name", 1)], unique=True)
        _indexes_ready = True
    return db


# Every collection that holds per-user data. Account deletion wipes all of them.
USER_COLLECTIONS = ("sites", "resumes", "resume_versions", "media", "ai_settings", "notifications",
                    "share_links", "github_repos", "sessions", "imports", "ai_cache")


def reset_for_tests():
    global _client, _indexes_ready
    _client, _indexes_ready = None, False
