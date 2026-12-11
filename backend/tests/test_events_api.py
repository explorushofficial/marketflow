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
from scripts.seed_events_template import seed_templates
from scripts.seed_instruments import seed_all

NIFTY_CSV = Path(__file__).resolve().parents[2] / "data" / "sample" / "NIFTY50_SYNTHETIC.csv"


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
def test_event_editorial_workflow_search_and_anchor_proposal():
    seed_all()
    admin_headers = _headers("admin_phase4@example.com", "Password123!", "admin")
    user_headers = _headers("student_phase4@example.com", "Password123!", "user")
    client = TestClient(app)

    # Import NIFTY 50 synthetic calendar so anchor proposal uses real trading dates
    client.post(
        "/api/admin/imports",
        headers=admin_headers,
        data={
            "symbol": "NIFTY 50",
            "source_name": "Synthetic Index",
            "source_url": "https://www.nseindia.com",
            "adjustment_basis": "raw",
            "dry_run": "false",
        },
        files={"file": ("NIFTY50_SYNTHETIC.csv", NIFTY_CSV.read_bytes(), "text/csv")},
    )

    # 1. Anchor proposal: Saturday 2025-02-01 -> Monday 2025-02-03
    r_sat = client.post(
        "/api/admin/events/propose-anchor",
        headers=admin_headers,
        json={"event_date": "2025-02-01", "event_time_ist": "11:00", "symbol": "NIFTY 50"},
    )
    assert r_sat.status_code == 200
    assert r_sat.json()["anchor_trading_date"] == "2025-02-03"

    # After close 16:00 on Wednesday 2025-02-05 -> Thursday 2025-02-06
    r_after = client.post(
        "/api/admin/events/propose-anchor",
        headers=admin_headers,
        json={"event_date": "2025-02-05", "event_time_ist": "16:00", "symbol": "NIFTY 50"},
    )
    assert r_after.status_code == 200
    assert r_after.json()["anchor_trading_date"] == "2025-02-06"

    # 2. Create draft event (non-https source initially)
    r_create = client.post(
        "/api/admin/events",
        headers=admin_headers,
        json={
            "title": "Synthetic RBI Policy Review Test Event",
            "category": "monetary_policy",
            "description": "Verified test event record for workflow verification in emulator.",
            "event_date": "2025-02-07",
            "event_time_ist": "10:00",
            "related_symbols": ["NIFTY 50", "RELIANCE"],
            "source_name": "RBI",
            "source_url": "http://insecure.example.com",
        },
    )
    assert r_create.status_code == 200
    evt = r_create.json()
    evt_id = evt["id"]
    assert evt["editorial_status"] == "draft"
    assert evt["anchor_trading_date"] == "2025-02-07"

    # Learner cannot view draft event
    assert client.get(f"/api/events/{evt_id}", headers=user_headers).status_code == 404

    # Submit for review
    r_sub = client.post(f"/api/admin/events/{evt_id}/submit", headers=admin_headers)
    assert r_sub.status_code == 200
    assert r_sub.json()["editorial_status"] == "in_review"

    # Publish fails without verification checkbox
    r_pub_fail1 = client.post(
        f"/api/admin/events/{evt_id}/publish",
        headers=admin_headers,
        json={"verified_against_source": False},
    )
    assert r_pub_fail1.status_code == 422

    # Publish fails without https URL
    r_pub_fail2 = client.post(
        f"/api/admin/events/{evt_id}/publish",
        headers=admin_headers,
        json={"verified_against_source": True},
    )
    assert r_pub_fail2.status_code == 422
    assert r_pub_fail2.json()["error"]["code"] == "INVALID_SOURCE_URL"

    # Fix source_url to https and publish
    client.patch(
        f"/api/admin/events/{evt_id}",
        headers=admin_headers,
        json={"source_url": "https://www.rbi.org.in/"},
    )
    r_pub = client.post(
        f"/api/admin/events/{evt_id}/publish",
        headers=admin_headers,
        json={"verified_against_source": True, "review_note": "Checked against RBI press release."},
    )
    assert r_pub.status_code == 200
    assert r_pub.json()["editorial_status"] == "published"
    assert r_pub.json()["published_at"] is not None

    # Learner can now list, search, and read detail
    r_list = client.get("/api/events?q=rbi&category=monetary_policy", headers=user_headers)
    assert r_list.status_code == 200
    assert any(item["id"] == evt_id for item in r_list.json()["items"])

    r_detail = client.get(f"/api/events/{evt_id}", headers=user_headers)
    assert r_detail.status_code == 200
    assert r_detail.json()["event"]["id"] == evt_id
    assert len(r_detail.json()["related_instruments"]) >= 1

    # Seed template script adds draft templates safely and idempotently
    added = seed_templates()
    assert added >= 0
    assert seed_templates() == 0
    # Ensure draft templates do NOT leak into learner /api/events
    r_learner_all = client.get("/api/events?limit=50", headers=user_headers)
    assert all(e["editorial_status"] == "published" for e in r_learner_all.json()["items"])

    # Rejecting a published event hides it from learners again
    r_rej = client.post(
        f"/api/admin/events/{evt_id}/reject",
        headers=admin_headers,
        json={"review_note": "Superseded test record."},
    )
    assert r_rej.status_code == 200
    assert r_rej.json()["editorial_status"] == "rejected"
    assert client.get(f"/api/events/{evt_id}", headers=user_headers).status_code == 404
