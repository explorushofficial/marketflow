from fastapi.testclient import TestClient

from app.main import app


def test_health_endpoint():
    client = TestClient(app)
    resp = client.get("/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["status"] == "ok"
    assert body["service"] == "marketflow-api"
    assert "timestamp" in body


def test_error_format_for_404():
    client = TestClient(app)
    resp = client.get("/nonexistent-route")
    assert resp.status_code == 404
    body = resp.json()
    assert "error" in body
    assert body["error"]["code"] == "HTTP_404"
    assert "message" in body["error"]
    assert "details" in body["error"]
