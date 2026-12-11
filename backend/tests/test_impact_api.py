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
def test_impact_endpoint_with_overlapping_events_and_benchmark_guard():
    seed_all()
    admin_headers = _headers("admin_phase5@example.com", "Password123!", "admin")
    user_headers = _headers("student_phase5@example.com", "Password123!", "user")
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

    # Create & publish two events inside the same window
    e1 = client.post(
        "/api/admin/events",
        headers=admin_headers,
        json={
            "title": "Primary Impact Test Event",
            "category": "monetary_policy",
            "description": "Published event around March 2025 synthetic data.",
            "event_date": "2025-03-05",
            "event_time_ist": "10:00",
            "related_symbols": ["RELIANCE", "NIFTY 50"],
            "source_name": "RBI",
            "source_url": "https://www.rbi.org.in/",
        },
    ).json()
    client.post(
        f"/api/admin/events/{e1['id']}/publish",
        headers=admin_headers,
        json={"verified_against_source": True},
    )

    e2 = client.post(
        "/api/admin/events",
        headers=admin_headers,
        json={
            "title": "Overlapping Context Event",
            "category": "macro",
            "description": "Second published event inside the 20-day window.",
            "event_date": "2025-03-12",
            "event_time_ist": "11:00",
            "related_symbols": ["NIFTY 50"],
            "source_name": "PIB",
            "source_url": "https://pib.gov.in/",
        },
    ).json()
    client.post(
        f"/api/admin/events/{e2['id']}/publish",
        headers=admin_headers,
        json={"verified_against_source": True},
    )

    # Impact query succeeds
    r = client.get(
        f"/api/impact?event_id={e1['id']}&symbol=RELIANCE&benchmark=NIFTY%2050&window=20",
        headers=user_headers,
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["window"] == 20
    assert body["disclaimer"] == "Historical association does not establish causation."
    assert len(body["series"]["dates"]) == 41
    assert body["metrics"]["relative_volume"] is not None
    assert len(body["overlapping_events"]) >= 1
    assert any(o["id"] == e2["id"] for o in body["overlapping_events"])

    # Sector benchmark without data rejected cleanly
    r_bad_bench = client.get(
        f"/api/impact?event_id={e1['id']}&symbol=RELIANCE&benchmark=NIFTY%20IT&window=5",
        headers=user_headers,
    )
    assert r_bad_bench.status_code == 422
    assert r_bad_bench.json()["error"]["code"] == "INSUFFICIENT_BENCHMARK_DATA"
