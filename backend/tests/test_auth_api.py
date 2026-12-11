import json
import os
import urllib.error
import urllib.request
from typing import Dict

import pytest
from fastapi.testclient import TestClient

from app.core.security import get_firestore_client
from app.main import app


def _emulator_available() -> bool:
    try:
        urllib.request.urlopen("http://127.0.0.1:9099/", timeout=1.5)
        urllib.request.urlopen("http://127.0.0.1:8080/", timeout=1.5)
        return True
    except Exception:
        return False


def _create_emulator_user_and_token(email: str, password: str) -> Dict[str, str]:
    signup_url = "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key"
    payload = json.dumps({"email": email, "password": password, "returnSecureToken": True}).encode()
    req = urllib.request.Request(
        signup_url, data=payload, headers={"Content-Type": "application/json"}, method="POST"
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode())
            return {"uid": data["localId"], "idToken": data["idToken"]}
    except urllib.error.HTTPError:
        signin_url = "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key"
        req2 = urllib.request.Request(
            signin_url, data=payload, headers={"Content-Type": "application/json"}, method="POST"
        )
        with urllib.request.urlopen(req2, timeout=5) as resp:
            data = json.loads(resp.read().decode())
            return {"uid": data["localId"], "idToken": data["idToken"]}


@pytest.mark.skipif(
    not _emulator_available(),
    reason="Firebase Auth/Firestore Emulators not running on 127.0.0.1:9099 & 8080",
)
def test_auth_bootstrap_roles_and_inactive_guard():
    os.environ["FIREBASE_AUTH_EMULATOR_HOST"] = "127.0.0.1:9099"
    os.environ["FIRESTORE_EMULATOR_HOST"] = "127.0.0.1:8080"

    client = TestClient(app)

    # 1. Missing token -> 401
    r_unauth = client.get("/api/auth/me")
    assert r_unauth.status_code == 401
    assert r_unauth.json()["error"]["code"] == "UNAUTHORIZED"

    # 2. Invalid token -> 401
    r_bad = client.get("/api/auth/me", headers={"Authorization": "Bearer invalid.jwt.token"})
    assert r_bad.status_code == 401
    assert r_bad.json()["error"]["code"] == "INVALID_TOKEN"

    # 3. Bootstrap ignores client-supplied role and assigns 'user'
    creds = _create_emulator_user_and_token("learner_phase2@example.com", "Password123!")
    headers = {"Authorization": f"Bearer {creds['idToken']}"}
    r_boot = client.post("/api/auth/bootstrap", json={"role": "admin"}, headers=headers)
    assert r_boot.status_code == 200
    profile = r_boot.json()
    assert profile["role"] == "user"
    assert profile["is_active"] is True

    # 4. Non-admin blocked from admin endpoint -> 403
    r_admin = client.get("/api/auth/admin-check", headers=headers)
    assert r_admin.status_code == 403
    assert r_admin.json()["error"]["code"] == "FORBIDDEN"

    # 5. Update display name works
    r_patch = client.patch("/api/auth/me", json={"display_name": "Priya Sharma"}, headers=headers)
    assert r_patch.status_code == 200
    assert r_patch.json()["display_name"] == "Priya Sharma"

    # 6. Inactive user blocked -> 403 ACCOUNT_INACTIVE
    db = get_firestore_client()
    db.collection("users").document(creds["uid"]).update({"is_active": False})
    r_inactive = client.get("/api/auth/me", headers=headers)
    assert r_inactive.status_code == 403
    assert r_inactive.json()["error"]["code"] == "ACCOUNT_INACTIVE"

    # 7. Promote to admin & active -> admin-check succeeds
    db.collection("users").document(creds["uid"]).update({"role": "admin", "is_active": True})
    r_admin_ok = client.get("/api/auth/admin-check", headers=headers)
    assert r_admin_ok.status_code == 200
    assert r_admin_ok.json()["role"] == "admin"
