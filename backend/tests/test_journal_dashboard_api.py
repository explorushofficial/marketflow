import json
import os
import urllib.error
import urllib.request
from pathlib import Path
from typing import Dict

import pytest
from fastapi.testclient import TestClient

from app.core.security import get_firestore_client
from app.main import app
from scripts.seed_instruments import seed_all

RELIANCE_CSV = Path(__file__).resolve().parents[2] / "data" / "sample" / "RELIANCE_SYNTHETIC.csv"


def _emulator_available() -> bool:
    try:
        urllib.request.urlopen("http://127.0.0.1:9099/", timeout=1.5)
        urllib.request.urlopen("http://127.0.0.1:8080/", timeout=1.5)
        return True
    except Exception:
        return False


def _headers(email: str, password: str, role: str) -> Dict[str, str]:
    os.environ["FIREBASE_AUTH_EMULATOR_HOST"] = "127.0.0.1:9099"
    os.environ["FIRESTORE_EMULATOR_HOST"] = "127.0.0.1:8080"
    signup_url = "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key"
    payload = json.dumps({"email": email, "password": password, "returnSecureToken": True}).encode()
    req = urllib.request.Request(
        signup_url, data=payload, headers={"Content-Type": "application/json"}, method="POST"
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode())
    except urllib.error.HTTPError:
        signin_url = "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key"
        req2 = urllib.request.Request(
            signin_url, data=payload, headers={"Content-Type": "application/json"}, method="POST"
        )
        with urllib.request.urlopen(req2, timeout=5) as resp:
            data = json.loads(resp.read().decode())

    uid = data["localId"]
    headers = {"Authorization": f"Bearer {data['idToken']}"}
    client = TestClient(app)
    client.post("/api/auth/bootstrap", json={}, headers=headers)
    if role == "admin":
        get_firestore_client().collection("users").document(uid).update({"role": "admin"})
    return headers


@pytest.mark.skipif(
    not _emulator_available(),
    reason="Firebase Auth/Firestore Emulators not running on 127.0.0.1:9099 & 8080",
)
def test_journal_isolation_no_lookahead_and_dashboard():
    seed_all()
    admin_headers = _headers("admin_phase7@example.com", "Password123!", "admin")
    user_a = _headers("student_a_p7@example.com", "Password123!", "user")
    user_b = _headers("student_b_p7@example.com", "Password123!", "user")
    client = TestClient(app)

    client.post(
        "/api/admin/imports",
        headers=admin_headers,
        data={
            "symbol": "RELIANCE",
            "source_name": "Synthetic Stock",
            "source_url": "https://www.nseindia.com",
            "adjustment_basis": "adjusted",
            "dry_run": "false",
        },
        files={"file": ("RELIANCE_SYNTHETIC.csv", RELIANCE_CSV.read_bytes(), "text/csv")},
    )

    # Create active replay session for User A
    sess = client.post(
        "/api/replay/sessions",
        headers=user_a,
        json={"symbol": "RELIANCE", "start_date": "2025-03-03", "starting_capital": 100000},
    ).json()
    sid = sess["session"]["id"]

    # Create journal entry linked to active replay session
    r_j = client.post(
        "/api/journal",
        headers=user_a,
        json={
            "title": "RELIANCE March Entry Hypothesis",
            "hypothesis": "Testing breakout volume follow-through.",
            "expected_outcome": "Gradual drift higher if volume sustains.",
            "reason_for_decision": "Prior sessions showed steady base.",
            "risk_note": "Exit if closes below entry by 3%.",
            "instrument_symbol": "RELIANCE",
            "replay_session_id": sid,
        },
    )
    assert r_j.status_code == 200
    jid = r_j.json()["id"]

    # User B gets 404 (not 403)
    assert client.get(f"/api/journal/{jid}", headers=user_b).status_code == 404
    assert client.patch(f"/api/journal/{jid}", headers=user_b, json={"title": "Hack"}).status_code == 404

    # Active session linked -> summary must be None (no look-ahead)
    r_get_active = client.get(f"/api/journal/{jid}", headers=user_a)
    assert r_get_active.status_code == 200
    assert r_get_active.json()["linked_replay"]["status"] == "active"
    assert r_get_active.json()["linked_replay"]["summary"] is None

    # Finish session -> journal detail now reveals completed replay summary
    client.post(f"/api/replay/sessions/{sid}/finish", headers=user_a)
    r_get_done = client.get(f"/api/journal/{jid}", headers=user_a)
    assert r_get_done.status_code == 200
    assert r_get_done.json()["linked_replay"]["status"] == "completed"
    assert r_get_done.json()["linked_replay"]["summary"]["session_id"] == sid

    # Update post-replay reflection fields
    r_upd = client.patch(
        f"/api/journal/{jid}",
        headers=user_a,
        json={
            "actual_observation": "Held cash only.",
            "lessons_learned": "Need clearer stop trigger.",
        },
    )
    assert r_upd.status_code == 200
    assert r_upd.json()["lessons_learned"] == "Need clearer stop trigger."

    # Filter list by symbol
    r_list = client.get("/api/journal?symbol=RELIANCE", headers=user_a)
    assert r_list.status_code == 200
    assert any(item["id"] == jid for item in r_list.json()["items"])

    # Dashboard returns real stats from Firestore
    r_dash = client.get("/api/dashboard", headers=user_a)
    assert r_dash.status_code == 200
    dash = r_dash.json()
    assert dash["supported_instruments"] >= 1
    assert dash["user_saved_sessions_count"] >= 1
    assert "Educational simulator only" in dash["disclaimer"]
