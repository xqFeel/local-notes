from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.config import get_settings


@pytest.fixture
def client(monkeypatch, tmp_path):
    vault = tmp_path / "vault"
    vault.mkdir()
    (vault / "工作").mkdir()
    (vault / "工作" / "项目.md").write_text("# 项目\n", encoding="utf-8")
    (vault / "工作" / "assets").mkdir()

    monkeypatch.setenv("NOTES_VAULT", str(vault))
    monkeypatch.setenv("NOTES_APP_DIR", str(tmp_path / "app"))
    monkeypatch.setenv("NOTES_INDEX_ON_STARTUP", "false")
    monkeypatch.setenv("NOTES_WATCH_ENABLED", "false")
    get_settings.cache_clear()

    from app.main import create_app

    with TestClient(create_app()) as test_client:
        yield test_client, vault
    get_settings.cache_clear()


def test_create_folder(client) -> None:
    test_client, vault = client

    created = test_client.post("/api/folders", json={"path": "归档/2026"})
    assert created.status_code == 201
    assert created.json() == {"path": "归档/2026"}
    assert (vault / "归档" / "2026").is_dir()

    duplicate = test_client.post("/api/folders", json={"path": "归档/2026"})
    assert duplicate.status_code == 409

    traversal = test_client.post("/api/folders", json={"path": "../outside"})
    assert traversal.status_code in (400, 403)


def test_rename_folder(client) -> None:
    test_client, vault = client

    renamed = test_client.post(
        "/api/folders/rename",
        json={"from": "工作", "to": "归档/工作"},
    )
    assert renamed.status_code == 200
    assert renamed.json() == {"from": "工作", "to": "归档/工作"}
    assert not (vault / "工作").exists()
    assert (vault / "归档" / "工作" / "项目.md").is_file()

    conflict = test_client.post(
        "/api/folders/rename",
        json={"from": "归档/工作", "to": "归档"},
    )
    assert conflict.status_code == 409

    into_self = test_client.post(
        "/api/folders/rename",
        json={"from": "归档", "to": "归档/嵌套"},
    )
    assert into_self.status_code == 400


def test_delete_folder_requires_empty(client) -> None:
    test_client, vault = client

    non_empty = test_client.delete("/api/folders", params={"path": "工作"})
    assert non_empty.status_code == 409

    (vault / "工作" / "项目.md").unlink()
    (vault / "工作" / "assets" / "orphan.png").write_bytes(b"png")
    removed = test_client.delete("/api/folders", params={"path": "工作"})
    assert removed.status_code == 204
    assert not (vault / "工作").exists()

    missing = test_client.delete("/api/folders", params={"path": "工作"})
    assert missing.status_code == 404

    file_path = (vault / "note.md")
    file_path.write_text("x", encoding="utf-8")
    not_folder = test_client.delete("/api/folders", params={"path": "note.md"})
    assert not_folder.status_code == 400
