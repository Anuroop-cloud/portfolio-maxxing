"""One-time setup: prints ADMIN_PASSWORD_HASH and APP_SECRET lines for your .env / Vercel env.

    python -m backend.setup
"""
import getpass

from cryptography.fernet import Fernet

from .security import hash_password


def main() -> None:
    while True:
        pw = getpass.getpass("Admin password (min 12 chars): ")
        if len(pw) < 12:
            print("Too short.")
            continue
        if pw != getpass.getpass("Repeat: "):
            print("Did not match.")
            continue
        break
    print("\nAdd these to .env (local) and to your Vercel project's environment variables:\n")
    print(f"ADMIN_PASSWORD_HASH='{hash_password(pw)}'")
    print(f"APP_SECRET='{Fernet.generate_key().decode()}'")
    print("\nKeep APP_SECRET stable: changing it makes stored AI keys unreadable (you'd re-enter them).")


if __name__ == "__main__":
    main()
