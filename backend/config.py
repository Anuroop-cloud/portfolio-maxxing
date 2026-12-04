"""
All configuration comes from environment variables (loaded from .env in dev).

  MONGODB_URI            MongoDB connection string (required in production)
  MONGO_DB_NAME          database name (default "portfolio")
  MONGO_MOCK=1           dev/test only: in-memory mongomock instead of a real server (refused in production)
  APP_SECRET             Fernet key from `python -m backend.setup`; encrypts stored AI keys and GitHub tokens
  APP_NAME               product name shown in the UI and emails (default "Proofolio")
  PUBLIC_URL             e.g. https://proofolio.app — used to build OAuth redirect URLs
  SIGNUPS_OPEN=0         close new email/password and Google sign-ups (default open)
  GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET   enables "Continue with Google"
  GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET   enables "Connect GitHub" (OAuth); without it users import by username
  GITHUB_TOKEN           optional server token for public GitHub reads (raises the 60 req/h anonymous limit)
  CRON_SECRET            protects /api/cron/sync (Vercel Cron sends it as a Bearer token)
  APP_ENV=production     production mode (Vercel sets VERCEL=1, which also counts)
  API_HOST / API_PORT    local uvicorn bind (default 127.0.0.1:8000)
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
APP_SECRET = os.getenv("APP_SECRET", "")
APP_NAME = os.getenv("APP_NAME", "Proofolio")
PUBLIC_URL = os.getenv("PUBLIC_URL", "").rstrip("/")
SIGNUPS_OPEN = os.getenv("SIGNUPS_OPEN", "1") != "0"
GOOGLE_CLIENT_ID = os.getenv("GOOGLE_CLIENT_ID", "")
GOOGLE_CLIENT_SECRET = os.getenv("GOOGLE_CLIENT_SECRET", "")
GITHUB_CLIENT_ID = os.getenv("GITHUB_CLIENT_ID", "")
GITHUB_CLIENT_SECRET = os.getenv("GITHUB_CLIENT_SECRET", "")
GITHUB_TOKEN = os.getenv("GITHUB_TOKEN", "")
CRON_SECRET = os.getenv("CRON_SECRET", "")
API_HOST = os.getenv("API_HOST", "127.0.0.1")
API_PORT = int(os.getenv("API_PORT", os.getenv("PORT", "8000")) or 8000)

SESSION_COOKIE = "pf_session"
OAUTH_COOKIE = "pf_oauth"
SESSION_TTL_SECONDS = 14 * 24 * 3600
LOGIN_WINDOW_SECONDS = 15 * 60
LOGIN_MAX_FAILURES = 5          # per IP + per account, inside the window
SIGNUPS_PER_IP_PER_HOUR = 5
MAX_IMAGE_BYTES = 4 * 1024 * 1024   # Vercel functions cap request bodies at ~4.5 MB
MAX_IMPORT_BYTES = 4 * 1024 * 1024
MAX_MEDIA_PER_USER = 40
MAX_VERSIONS_PER_USER = 200
MAX_LINKS_PER_USER = 100
LINK_VIEW_RETENTION_DAYS = 180

SHARED_DIR = ROOT / "shared"
