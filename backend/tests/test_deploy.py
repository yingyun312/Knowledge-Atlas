import pytest
from fastapi.testclient import TestClient

from app import deploy
from app.main import create_app


DEMO_ORIGIN = "https://ui.example.test"
RECAP = {
    "rootTopic": "复盘主题",
    "visitedNodes": [{"id": "n1", "title": "已访问", "summary": "记录一条认识"}],
    "visitedEdges": [],
    "sources": [],
}


def production_app(monkeypatch):
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("CORS_ALLOW_ORIGINS", f" {DEMO_ORIGIN}, {DEMO_ORIGIN} ")
    monkeypatch.setenv("API_RATE_LIMIT_REQUESTS", "1")
    monkeypatch.setenv("API_RATE_LIMIT_WINDOW_SECONDS", "60")
    return create_app()


def test_cross_origin_preflight_allows_only_configured_origin(monkeypatch):
    api = production_app(monkeypatch)
    with TestClient(api) as client:
        headers = {
            "Origin": DEMO_ORIGIN,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "Content-Type",
        }
        allowed = client.options("/api/explorations/recap", headers=headers)
        assert allowed.status_code == 200
        assert allowed.headers["access-control-allow-origin"] == DEMO_ORIGIN
        assert "access-control-allow-credentials" not in allowed.headers
        assert "POST" in allowed.headers["access-control-allow-methods"]

        headers["Origin"] = DEMO_ORIGIN + ".other.test"
        denied = client.options("/api/explorations/recap", headers=headers)
        assert denied.status_code == 400
        assert "access-control-allow-origin" not in denied.headers


def test_production_limits_public_api_by_asgi_client(monkeypatch):
    api = production_app(monkeypatch)
    with TestClient(api, client=("192.0.2.1", 50000)) as client:
        first = client.post("/api/explorations/recap", json=RECAP)
        assert first.status_code == 200

        # The same ASGI client cannot evade its quota by sending a forwarded IP.
        limited = client.post(
            "/api/explorations/recap",
            json=RECAP,
            headers={"Origin": DEMO_ORIGIN, "X-Forwarded-For": "192.0.2.2"},
        )
        assert limited.status_code == 429
        assert limited.json()["error"]["code"] == "RATE_LIMITED"
        assert limited.json()["error"]["retryable"] is True
        assert 1 <= int(limited.headers["retry-after"]) <= 60
        assert limited.headers["access-control-allow-origin"] == DEMO_ORIGIN
        assert limited.headers["access-control-expose-headers"] == "Retry-After"
        assert client.get("/api/health").status_code == 200

    with TestClient(api, client=("192.0.2.2", 50000)) as other:
        assert other.post("/api/explorations/recap", json=RECAP).status_code == 200


def test_production_omits_debug_search_and_development_keeps_it(monkeypatch):
    with TestClient(production_app(monkeypatch)) as client:
        assert client.get("/api/search", params={"q": "关键词"}).status_code == 404
        assert "/api/search" not in client.get("/openapi.json").json()["paths"]

    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("CORS_ALLOW_ORIGINS", "")
    with TestClient(create_app()) as client:
        assert "/api/search" in client.get("/openapi.json").json()["paths"]
        assert client.get("/api/search").status_code == 422


@pytest.mark.parametrize("origin", ["*", "https://*.example.test", "https://ui.example.test/abc"])
def test_cors_configuration_rejects_wildcards_and_paths(monkeypatch, origin):
    monkeypatch.setenv("CORS_ALLOW_ORIGINS", origin)
    with pytest.raises(ValueError, match="CORS_ALLOW_ORIGINS"):
        create_app()


def test_limiter_denies_new_clients_at_capacity_and_resets_window(monkeypatch):
    now = 100.0
    monkeypatch.setattr(deploy.time, "monotonic", lambda: now)
    limiter = deploy.ApiRateLimit(requests=1, window_seconds=10, max_clients=1)
    assert limiter.retry_after("192.0.2.1") is None
    assert limiter.retry_after("192.0.2.2") == 10
    now = 110.0
    assert limiter.retry_after("192.0.2.2") is None
    assert limiter.retry_after("192.0.2.1") == 10
