"""One-time setup: prints the secrets to put in .env (or Vercel → Settings → Environment Variables).

    python -m backend.setup
"""
from cryptography.fernet import Fernet
import secrets

if __name__ == "__main__":
    print("# Paste into .env (never commit it):")
    print(f"APP_SECRET={Fernet.generate_key().decode()}")
    print(f"CRON_SECRET={secrets.token_urlsafe(32)}")
    print("\n# Then create your own account with your current content:")
    print("#   python -m backend.seed --email you@example.com --username your-name")
