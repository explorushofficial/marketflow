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
from app.repositories.price_series_repo import get_year_bucket, price_cache
from scripts.seed_instruments import seed_all

SAMPLE_CSV = Path(__file__).resolve().parents[2] / "data" / "sample" / "RELIANCE_SYNTHETIC.csv"


def _emulator_available() -> bool:
    try:
        urllib.request.urlopen("http://127.0.0.1:9099/", timeout=1.5)
        urllib.request.urlopen("http://127.0.0.1:8080/", timeout=1.5)
        return True
    except Exception:
        return False


def _emulator_headers(email: str, password: str, role: str) -> Dict[str, str]:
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
    token = data["idToken"]
    headers = {"Authorization": f"Bearer {token}"}
    client = TestClient(app)
    client.post("/api/auth/bootstrap", json={}, headers=headers)
    if role == "admin":
        get_firestore_client().collection("users").document(uid).update({"role": "admin"})
    return headers


@pytest.mark.skipif(
    not _emulator_available(),
    reason="Firebase Auth/Firestore Emulators not running on 127.0.0.1:9099 & 8080",
)
def test_csv_import_idempotency_validation_and_coverage():
    price_cache.clear()
    db = get_firestore_client()
    # Clean reliance bucket if lingering from prior run
    db.collection("price_series").document("RELIANCE_2025").delete()

    seed_all()
    admin_headers = _emulator_headers("admin_phase3@example.com", "Password123!", "admin")
    user_headers = _emulator_headers("student_phase3@example.com", "Password123!", "user")
    client = TestClient(app)

    # Non-admin blocked from admin endpoints
    assert client.get("/api/admin/coverage", headers=user_headers).status_code == 403

    # Wrong columns rejected
    bad_cols = b"foo,bar\n1,2\n"
    r_bad_cols = client.post(
        "/api/admin/imports",
        headers=admin_headers,
        data={
            "symbol": "RELIANCE",
            "source_name": "Test",
            "source_url": "https://www.nseindia.com",
            "adjustment_basis": "adjusted",
            "dry_run": "true",
        },
        files={"file": ("bad.csv", bad_cols, "text/csv")},
    )
    assert r_bad_cols.status_code == 422
    assert r_bad_cols.json()["error"]["code"] == "MISSING_CSV_COLUMNS"

    # Oversize file rejected (>5 MB)
    oversize = b"Date,Open,High,Low,Close,Volume\n" + (b"2025-01-01,10,12,9,11,100\n" * 220000)
    r_big = client.post(
        "/api/admin/imports",
        headers=admin_headers,
        data={
            "symbol": "RELIANCE",
            "source_name": "Test",
            "source_url": "https://www.nseindia.com",
            "adjustment_basis": "adjusted",
            "dry_run": "true",
        },
        files={"file": ("big.csv", oversize, "text/csv")},
    )
    assert r_big.status_code == 413
    assert r_big.json()["error"]["code"] == "FILE_TOO_LARGE"

    # Invalid rows counted and listed (future date, low>high, duplicate date, negative price)
    mixed_csv = (
        b"Date,Open,High,Low,Close,Volume\n"
        b"2025-01-01,100,105,98,102,1000\n"
        b"2025-01-01,100,105,98,102,1000\n"
        b"2099-01-01,100,105,98,102,1000\n"
        b"2025-01-02,100,95,98,102,1000\n"
        b"2025-01-03,-10,105,98,102,1000\n"
    )
    r_invalid = client.post(
        "/api/admin/imports",
        headers=admin_headers,
        data={
            "symbol": "RELIANCE",
            "source_name": "Synthetic",
            "source_url": "https://example.com/nse",
            "adjustment_basis": "raw",
            "dry_run": "true",
        },
        files={"file": ("mixed.csv", mixed_csv, "text/csv")},
    )
    assert r_invalid.status_code == 200
    inv_body = r_invalid.json()
    assert inv_body["dry_run"] is True
    assert inv_body["new_rows"] == 1
    assert inv_body["invalid_rows"] == 4
    assert len(inv_body["invalid_row_samples"]) == 4
    # Dry-run must NOT persist bucket
    assert get_year_bucket("RELIANCE", 2025, use_cache=False) is None

    # Import full synthetic CSV
    csv_bytes = SAMPLE_CSV.read_bytes()
    r_imp1 = client.post(
        "/api/admin/imports",
        headers=admin_headers,
        data={
            "symbol": "RELIANCE",
            "source_name": "Synthetic NSE Sample",
            "source_url": "https://www.nseindia.com/sample",
            "adjustment_basis": "adjusted",
            "dry_run": "false",
        },
        files={"file": ("RELIANCE_SYNTHETIC.csv", csv_bytes, "text/csv")},
    )
    assert r_imp1.status_code == 200
    b1 = r_imp1.json()
    assert b1["status"] == "completed"
    assert b1["new_rows"] == 85
    assert b1["updated_rows"] == 0
    assert b1["duplicate_rows"] == 0
    assert b1["invalid_rows"] == 0

    # Re-import exact same CSV -> 0 new, 0 updated, 85 duplicates, 0 duplicate dates stored
    r_imp2 = client.post(
        "/api/admin/imports",
        headers=admin_headers,
        data={
            "symbol": "RELIANCE",
            "source_name": "Synthetic NSE Sample",
            "source_url": "https://www.nseindia.com/sample",
            "adjustment_basis": "adjusted",
            "dry_run": "false",
        },
        files={"file": ("RELIANCE_SYNTHETIC.csv", csv_bytes, "text/csv")},
    )
    assert r_imp2.status_code == 200
    b2 = r_imp2.json()
    assert b2["new_rows"] == 0
    assert b2["updated_rows"] == 0
    assert b2["duplicate_rows"] == 85

    bucket = get_year_bucket("RELIANCE", 2025, use_cache=False)
    assert bucket is not None
    assert bucket["row_count"] == 85
    dates = [r["d"] for r in bucket["rows"]]
    assert len(dates) == len(set(dates)) == 85
    assert dates == sorted(dates)

    # Merge update on an existing date + add a new date
    patch_csv = (
        b"Date,Open,High,Low,Close,Volume\n"
        b"2025-01-01,1200,1220,1190,1215,1500000\n"
        b"2025-06-02,1300,1310,1290,1305,900000\n"
    )
    r_imp3 = client.post(
        "/api/admin/imports",
        headers=admin_headers,
        data={
            "symbol": "RELIANCE",
            "source_name": "Synthetic NSE Sample Patch",
            "source_url": "https://www.nseindia.com/sample",
            "adjustment_basis": "adjusted",
            "dry_run": "false",
        },
        files={"file": ("patch.csv", patch_csv, "text/csv")},
    )
    assert r_imp3.status_code == 200
    b3 = r_imp3.json()
    assert b3["new_rows"] == 1
    assert b3["updated_rows"] == 1

    # Coverage and stats
    cov = client.get("/api/admin/coverage", headers=admin_headers)
    assert cov.status_code == 200
    rel = [c for c in cov.json() if c["symbol"] == "RELIANCE"][0]
    assert rel["row_count"] == 86
    assert rel["first_date"] == "2025-01-01"
    assert rel["last_date"] == "2025-06-02"
    assert rel["missing_business_days_count"] > 0
