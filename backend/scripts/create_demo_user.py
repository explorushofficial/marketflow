"""
Create demo learner and admin accounts using Firebase Admin SDK.
Reads credentials from environment variables or interactive CLI prompts;
never stores passwords in source code.

Usage:
  python scripts/create_demo_user.py
  # Optional env vars:
  # DEMO_USER_EMAIL, DEMO_USER_PASSWORD, DEMO_USER_NAME
  # DEMO_ADMIN_EMAIL, DEMO_ADMIN_PASSWORD, DEMO_ADMIN_NAME
"""

import argparse
import getpass
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from firebase_admin import auth as fb_auth  # noqa: E402
from app.core.security import get_firestore_client, init_firebase_app  # noqa: E402


def _prompt_or_env(env_key: str, prompt_text: str, secret: bool = False) -> str:
    val = os.environ.get(env_key, "").strip()
    if val:
        return val
    if secret:
        return getpass.getpass(prompt_text).strip()
    return input(prompt_text).strip()


def upsert_user(email: str, password: str, display_name: str, role: str) -> str:
    init_firebase_app()
    db = get_firestore_client()

    try:
        user_record = fb_auth.get_user_by_email(email)
        fb_auth.update_user(user_record.uid, password=password, display_name=display_name)
    except fb_auth.UserNotFoundError:
        user_record = fb_auth.create_user(
            email=email,
            password=password,
            display_name=display_name,
            email_verified=True,
        )

    fb_auth.set_custom_user_claims(user_record.uid, {"role": role})
    now = datetime.now(timezone.utc).isoformat()
    ref = db.collection("users").document(user_record.uid)
    snap = ref.get()
    created_at = (snap.to_dict() or {}).get("created_at", now) if snap.exists else now
    ref.set(
        {
            "id": user_record.uid,
            "uid": user_record.uid,
            "email": email.lower(),
            "display_name": display_name,
            "role": role,
            "is_active": True,
            "created_at": created_at,
            "updated_at": now,
        }
    )
    return user_record.uid


def main() -> None:
    parser = argparse.ArgumentParser(description="Create MARKETFLOW demo user and admin accounts.")
    parser.add_argument("--skip-user", action="store_true")
    parser.add_argument("--skip-admin", action="store_true")
    args = parser.parse_args()

    if not args.skip_user:
        u_email = _prompt_or_env("DEMO_USER_EMAIL", "Demo learner email: ")
        u_pass = _prompt_or_env("DEMO_USER_PASSWORD", "Demo learner password: ", secret=True)
        u_name = os.environ.get("DEMO_USER_NAME", "Demo Student").strip() or "Demo Student"
        if not u_email or len(u_pass) < 6:
            raise SystemExit("Learner email and password (>= 6 chars) are required.")
        uid = upsert_user(u_email, u_pass, u_name, "user")
        print(f"Upserted learner user uid={uid} email={u_email}")

    if not args.skip_admin:
        a_email = _prompt_or_env("DEMO_ADMIN_EMAIL", "Demo admin email: ")
        a_pass = _prompt_or_env("DEMO_ADMIN_PASSWORD", "Demo admin password: ", secret=True)
        a_name = os.environ.get("DEMO_ADMIN_NAME", "Dataset Admin").strip() or "Dataset Admin"
        if not a_email or len(a_pass) < 6:
            raise SystemExit("Admin email and password (>= 6 chars) are required.")
        uid = upsert_user(a_email, a_pass, a_name, "admin")
        print(f"Upserted admin user uid={uid} email={a_email}")


if __name__ == "__main__":
    main()
