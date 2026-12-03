"""
All configuration comes from environment variables (loaded from .env in dev).

  MONGODB_URI           MongoDB connection string (required in production)
  MONGO_DB_NAME         database name (default "portfolio")
  MONGO_MOCK=1          dev/test only: in-memory mongomock instead of a real server (refused in production)
  ADMIN_PASSWORD_HASH   scrypt hash from `python -m backend.setup` (admin login is disabled without it)
  APP_SECRET            Fernet key from `python -m backend.setup`; encrypts stored AI API keys
  APP_ENV=production    production mode (Vercel sets VERCEL=1, which also counts)
  API_HOST / API_PORT   local uvicorn bind (default 127.0.0.1:8000)
"""
import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")

IS_PRODUCTION = os.getenv("APP_ENV", "").lower() == "production" or bool(os.getenv("VERCEL"))
MONGODB_URI = os.getenv("MONGODB_URI") or os.getenv("MONGO_URI") or ""
MONGO_DB_NAME = os.getenv("MONGO_DB_NAME", "portfolio")
MONGO_MOCK = os.getenv("MONGO_MOCK") == "1" and not IS_PRODUCTION
ADMIN_PASSWORD_HASH = os.getenv("ADMIN_PASSWORD_HASH", "")
APP_SECRET = os.getenv("APP_SECRET", "")
API_HOST = os.getenv("API_HOST", "127.0.0.1")
API_PORT = int(os.getenv("API_PORT", os.getenv("PORT", "8000")) or 8000)

# Single-owner today. Every document carries owner_id so multi-tenant is an extension, not a rewrite.
OWNER_ID = "owner"

SESSION_COOKIE = "pf_session"
SESSION_TTL_SECONDS = 7 * 24 * 3600
LOGIN_WINDOW_SECONDS = 15 * 60
LOGIN_MAX_FAILURES = 5
MAX_IMAGE_BYTES = 4 * 1024 * 1024  # Vercel functions cap request bodies at ~4.5 MB

SHARED_DIR = ROOT / "shared"
