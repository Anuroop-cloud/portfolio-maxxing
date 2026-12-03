"""MongoDB access. One client per process (reused across warm serverless invocations)."""
from datetime import datetime, timezone

from fastapi import HTTPException

from . import config

_client = None
_indexes_ready = False


def utcnow() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)  # Mongo stores naive UTC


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
        # TTL indexes let MongoDB delete expired sessions / old login failures on its own.
        db.sessions.create_index("expires_at", expireAfterSeconds=0)
        db.login_failures.create_index("at", expireAfterSeconds=config.LOGIN_WINDOW_SECONDS)
        db.login_failures.create_index("ip")
        db.resume_versions.create_index([("owner_id", 1), ("created_at", -1)])
        _indexes_ready = True
    return db


def reset_for_tests():
    global _client, _indexes_ready
    _client, _indexes_ready = None, False
