"""Vercel serverless entry point: exposes the FastAPI app from backend/main.py."""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from backend.main import app  # noqa: E402,F401
