from __future__ import annotations

from fastapi.testclient import TestClient

from app.config import get_settings


def test_health(monkeypatch, tmp_path) -> None:
    monkeypatch.setenv("NOTES_VAULT", str(tmp_path / "vault"))
    monkeypatch.setenv("NOTES_APP_DIR", str(tmp_path / "app"))
    monkeypatch.setenv("NOTES_INDEX_ON_STARTUP", "false")
    monkeypatch.setenv("NOTES_WATCH_ENABLED", "false")
    get_settings.cache_clear()

    from app.main import create_app

    try:
        with TestClient(create_app()) as client:
            response = client.get("/api/health")
            assert response.status_code == 200
            body = response.json()
            assert body["status"] == "ok"
            assert body["index_state"] == "idle"

            settings = client.get("/api/settings")
            assert settings.status_code == 200
            assert settings.json()["vault_path"].endswith("vault")
    finally:
        get_settings.cache_clear()
