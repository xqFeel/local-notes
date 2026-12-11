from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.config import get_settings


@pytest.fixture
def client(monkeypatch, tmp_path):
    vault = tmp_path / "vault"
    (vault / "工作").mkdir(parents=True)
    (vault / "工作" / "项目.md").write_text("# 项目\n\n内容\n", encoding="utf-8")
    (vault / "工作" / "assets").mkdir()
    (vault / "收件箱.md").write_text("", encoding="utf-8")
    (vault / "ignore.txt").write_text("x", encoding="utf-8")

    monkeypatch.setenv("NOTES_VAULT", str(vault))
    monkeypatch.setenv("NOTES_APP_DIR", str(tmp_path / "app"))
    monkeypatch.setenv("NOTES_INDEX_ON_STARTUP", "false")
    monkeypatch.setenv("NOTES_WATCH_ENABLED", "false")
    get_settings.cache_clear()

    from app.main import create_app

    with TestClient(create_app()) as test_client:
        yield test_client, vault
    get_settings.cache_clear()


def test_full_tree(client) -> None:
    test_client, _ = client
    response = test_client.get("/api/tree")
    assert response.status_code == 200

    body = response.json()
    nodes = body["nodes"]
    assert [node["name"] for node in nodes] == ["工作", "ignore.txt", "收件箱.md"]
    assert nodes[0]["type"] == "dir"

    work_children = nodes[0]["children"]
    assert [child["name"] for child in work_children] == ["项目.md"]
    assert work_children[0]["is_markdown"] is True


def test_single_level_tree(client) -> None:
    test_client, _ = client
    response = test_client.get("/api/tree", params={"path": "工作"})
    assert response.status_code == 200
    body = response.json()
    assert body["path"] == "工作"
    assert [node["name"] for node in body["nodes"]] == ["项目.md"]


def test_tree_rejects_traversal(client) -> None:
    test_client, _ = client
    response = test_client.get("/api/tree", params={"path": "../outside"})
    assert response.status_code in (400, 403)


def test_read_write_and_conflict(client) -> None:
    test_client, _ = client

    read = test_client.get("/api/files/content", params={"path": "工作/项目.md"})
    assert read.status_code == 200
    body = read.json()
    assert body["content"].startswith("# 项目")
    old_hash = body["hash"]

    saved = test_client.put(
        "/api/files/content",
        json={"path": "工作/项目.md", "content": "# 新标题\n", "base_hash": old_hash},
    )
    assert saved.status_code == 200
    assert saved.json()["content"] == "# 新标题\n"

    stale = test_client.put(
        "/api/files/content",
        json={"path": "工作/项目.md", "content": "stale", "base_hash": old_hash},
    )
    assert stale.status_code == 409

    forced = test_client.put(
        "/api/files/content",
        json={"path": "工作/项目.md", "content": "forced"},
    )
    assert forced.status_code == 200


def test_create_rename_delete(client) -> None:
    test_client, vault = client

    created = test_client.post("/api/files", json={"path": "新笔记.md", "content": "# 新"})
    assert created.status_code == 201
    created_text = (vault / "新笔记.md").read_text(encoding="utf-8")
    assert created_text.startswith("---\nnote_id: ")
    assert created_text.endswith("# 新")

    duplicate = test_client.post("/api/files", json={"path": "新笔记.md"})
    assert duplicate.status_code == 409

    renamed = test_client.post(
        "/api/files/rename",
        json={"from": "新笔记.md", "to": "归档/新笔记.md"},
    )
    assert renamed.status_code == 200
    assert not (vault / "新笔记.md").exists()
    assert (vault / "归档" / "新笔记.md").exists()

    deleted = test_client.delete("/api/files", params={"path": "归档/新笔记.md"})
    assert deleted.status_code == 204
    assert not (vault / "归档" / "新笔记.md").exists()


def test_delete_document_removes_referenced_assets(client) -> None:
    test_client, vault = client
    asset = vault / "工作" / "assets" / "shot.png"
    asset.write_bytes(b"png")
    (vault / "工作" / "带图.md").write_text(
        "![截图](assets/shot.png)\n", encoding="utf-8"
    )

    response = test_client.delete("/api/files", params={"path": "工作/带图.md"})
    assert response.status_code == 204
    assert not (vault / "工作" / "带图.md").exists()
    assert not asset.exists()


def test_rejects_non_markdown_and_traversal(client) -> None:
    test_client, _ = client
    assert test_client.get("/api/files/content", params={"path": "ignore.txt"}).status_code == 400
    traversal = test_client.get("/api/files/content", params={"path": "../x.md"})
    assert traversal.status_code in (400, 403)


def test_asset_upload_and_read(client) -> None:
    test_client, vault = client
    payload = b"\x89PNG\r\n\x1a\nfake"

    uploaded = test_client.post(
        "/api/assets",
        data={"note_path": "工作/项目.md"},
        files={"file": ("shot.png", payload, "image/png")},
    )
    assert uploaded.status_code == 201
    body = uploaded.json()
    assert body["path"].startswith("工作/assets/image-")
    assert body["size"] == len(payload)
    assert (vault / body["path"]).read_bytes() == payload

    fetched = test_client.get("/api/assets", params={"path": body["path"]})
    assert fetched.status_code == 200
    assert fetched.content == payload


def test_asset_rejects_non_image(client) -> None:
    test_client, _ = client
    response = test_client.post(
        "/api/assets",
        data={"note_path": "工作/项目.md"},
        files={"file": ("note.txt", b"hello", "text/plain")},
    )
    assert response.status_code == 415
