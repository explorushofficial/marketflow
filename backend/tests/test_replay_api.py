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
def test_replay_no_lookahead_orders_idempotency_and_summary():
    seed_all()
    admin_headers = _headers("admin_phase6@example.com", "Password123!", "admin")
    user_a = _headers("student_a_p6@example.com", "Password123!", "user")
    user_b = _headers("student_b_p6@example.com", "Password123!", "user")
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

    # 1. Replay range exposes only dates, never prices
    r_range = client.get("/api/instruments/RELIANCE/replay-range", headers=user_a)
    assert r_range.status_code == 200
    range_body = r_range.json()
    assert "earliest_start_date" in range_body
    assert "latest_end_date" in range_body
    assert "rows" not in range_body

    # 2. Start on Saturday 2025-03-01 -> snaps forward to 2025-03-03
    r_sess = client.post(
        "/api/replay/sessions",
        headers=user_a,
        json={"symbol": "RELIANCE", "start_date": "2025-03-01", "starting_capital": 100000},
    )
    assert r_sess.status_code == 200
    s_body = r_sess.json()
    sid = s_body["session"]["id"]
    visible_date = s_body["session"]["current_visible_date"]
    assert visible_date == "2025-03-03"
    assert s_body["snapped_start_date_notice"] is not None
    assert all(c["d"] <= visible_date for c in s_body["visible_candles"])
    assert all(p["date"] <= visible_date for p in s_body["equity_curve"])

    # 3. Other user gets 404 (not 403)
    assert client.get(f"/api/replay/sessions/{sid}", headers=user_b).status_code == 404

    # 4. Summary blocked before completion (409)
    assert client.get(f"/api/replay/sessions/{sid}/summary", headers=user_a).status_code == 409

    # 5. Oversell blocked
    r_oversell = client.post(
        f"/api/replay/sessions/{sid}/orders",
        headers={**user_a, "Idempotency-Key": "oversell-1"},
        json={"side": "SELL", "quantity": 5},
    )
    assert r_oversell.status_code == 422

    # 6. Submit BUY order with idempotency key & verify duplicate returns exact same order
    r_ord1 = client.post(
        f"/api/replay/sessions/{sid}/orders",
        headers={**user_a, "Idempotency-Key": "buy-key-1"},
        json={"side": "BUY", "quantity": 10},
    )
    assert r_ord1.status_code == 200
    ord1 = r_ord1.json()
    assert ord1["status"] == "pending"

    r_ord1_dup = client.post(
        f"/api/replay/sessions/{sid}/orders",
        headers={**user_a, "Idempotency-Key": "buy-key-1"},
        json={"side": "BUY", "quantity": 10},
    )
    assert r_ord1_dup.status_code == 200
    assert r_ord1_dup.json()["id"] == ord1["id"]

    # 7. Double-advance race protection (wrong expected_version -> 409)
    r_stale = client.post(
        f"/api/replay/sessions/{sid}/advance",
        headers=user_a,
        json={"expected_version": 1},  # order submit bumped version to 2
    )
    assert r_stale.status_code == 409

    # 8. Advance executes BUY at next open
    r_adv1 = client.post(
        f"/api/replay/sessions/{sid}/advance",
        headers=user_a,
        json={"expected_version": 2},
    )
    assert r_adv1.status_code == 200
    adv1 = r_adv1.json()
    assert adv1["session"]["current_visible_date"] > visible_date
    assert adv1["executed_order"]["status"] == "executed"
    assert adv1["portfolio"]["held_qty"] == 10
    assert adv1["new_candle"]["d"] == adv1["session"]["current_visible_date"]

    # 9. Insufficient cash order rejected at execution without revealing future price on submit
    r_huge = client.post(
        f"/api/replay/sessions/{sid}/orders",
        headers={**user_a, "Idempotency-Key": "buy-huge-1"},
        json={"side": "BUY", "quantity": 5000},
    )
    assert r_huge.status_code == 200
    assert r_huge.json()["status"] == "pending"

    r_adv2 = client.post(
        f"/api/replay/sessions/{sid}/advance",
        headers=user_a,
        json={"expected_version": adv1["session"]["version"] + 1},
    )
    assert r_adv2.status_code == 200
    assert r_adv2.json()["executed_order"]["status"] == "rejected"
    assert "Insufficient cash" in r_adv2.json()["executed_order"]["rejection_reason"]

    # 10. Partial SELL + weighted avg preserved + completed trades increments
    r_sell = client.post(
        f"/api/replay/sessions/{sid}/orders",
        headers={**user_a, "Idempotency-Key": "sell-part-1"},
        json={"side": "SELL", "quantity": 4},
    )
    assert r_sell.status_code == 200
    r_adv3 = client.post(
        f"/api/replay/sessions/{sid}/advance",
        headers=user_a,
        json={"expected_version": r_adv2.json()["session"]["version"] + 1},
    )
    assert r_adv3.status_code == 200
    assert r_adv3.json()["portfolio"]["held_qty"] == 6
    assert r_adv3.json()["portfolio"]["completed_trades"] == 1
    assert r_adv3.json()["portfolio"]["avg_entry_price"] == adv1["portfolio"]["avg_entry_price"]

    # 11. Refresh restores exact state and contains no future dates
    r_refresh = client.get(f"/api/replay/sessions/{sid}", headers=user_a)
    assert r_refresh.status_code == 200
    ref_body = r_refresh.json()
    cur_vdate = ref_body["session"]["current_visible_date"]
    assert all(c["d"] <= cur_vdate for c in ref_body["visible_candles"])
    assert all(p["date"] <= cur_vdate for p in ref_body["equity_curve"])

    # 12. Finish session and read summary
    r_fin = client.post(f"/api/replay/sessions/{sid}/finish", headers=user_a)
    assert r_fin.status_code == 200
    fin_body = r_fin.json()
    assert fin_body["status"] == "completed"
    assert "Gross, before brokerage" in fin_body["disclaimer"]

    # 13. Cash-only session & end-of-data completion
    end_date = range_body["latest_end_date"]
    r_cash = client.post(
        "/api/replay/sessions",
        headers=user_a,
        json={"symbol": "RELIANCE", "start_date": end_date, "starting_capital": 50000},
    )
    assert r_cash.status_code == 200
    cash_sid = r_cash.json()["session"]["id"]
    # Cannot submit order when at end of data
    r_eod_ord = client.post(
        f"/api/replay/sessions/{cash_sid}/orders",
        headers={**user_a, "Idempotency-Key": "eod-1"},
        json={"side": "BUY", "quantity": 1},
    )
    assert r_eod_ord.status_code == 422
    r_cash_fin = client.post(f"/api/replay/sessions/{cash_sid}/finish", headers=user_a)
    assert r_cash_fin.status_code == 200
    assert r_cash_fin.json()["portfolio"]["gross_return_pct"] == 0.0
    assert r_cash_fin.json()["portfolio"]["completed_trades"] == 0
