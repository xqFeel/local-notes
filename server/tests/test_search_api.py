from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.config import get_settings


@pytest.fixture
def client(monkeypatch, tmp_path):
    vault = tmp_path / "vault"
    (vault / "工作").mkdir(parents=True)
    (vault / "工作" / "项目.md").write_text(
        "---\ntags: [project]\n---\n# 项目\n\n"
        "[[需求]] 和 [[需求#^blk-100]] 独特短语 #计划\n",
        encoding="utf-8",
    )
    (vault / "工作" / "需求.md").write_text(
        "# 需求\n\n## 设计\n\n需求内容\n\n块内容 ^blk-100\n",
        encoding="utf-8",
    )
    (vault / "收件箱.md").write_text("[[项目]]\n", encoding="utf-8")

    monkeypatch.setenv("NOTES_VAULT", str(vault))
    monkeypatch.setenv("NOTES_APP_DIR", str(tmp_path / "app"))
    monkeypatch.setenv("NOTES_INDEX_ON_STARTUP", "false")
    monkeypatch.setenv("NOTES_WATCH_ENABLED", "false")
    get_settings.cache_clear()

    from app.main import create_app

    with TestClient(create_app()) as test_client:
        test_client.app.state.index_service.scan()
        yield test_client

    get_settings.cache_clear()


def test_index_status(client) -> None:
    response = client.get("/api/index/status")
    assert response.status_code == 200
    body = response.json()
    assert body["state"] == "idle"
    assert body["total"] == 3


def test_search_endpoint(client) -> None:
    response = client.get("/api/search", params={"q": "独特短语"})
    assert response.status_code == 200
    body = response.json()
    assert body["total"] >= 1
    assert any(item["path"] == "工作/项目.md" for item in body["items"])


def test_search_prefers_file_names(client) -> None:
    client.post("/api/files", json={"path": "Alpha.md", "content": "正文 beta\n"})
    client.post("/api/files", json={"path": "Beta.md", "content": "正文 alpha\n"})
    client.app.state.index_service.scan()

    response = client.get("/api/search", params={"q": "alpha"})
    assert response.status_code == 200
    items = response.json()["items"]
    assert items[0]["path"] == "Alpha.md"


def test_tags_endpoints(client) -> None:
    tags = client.get("/api/tags").json()["items"]
    assert "project" in {item["name"] for item in tags}

    docs = client.get("/api/tags/project/docs").json()
    assert docs["total"] == 1
    assert docs["items"][0]["path"] == "工作/项目.md"


def test_vault_switch_is_persisted_for_restart(client, tmp_path) -> None:
    other = tmp_path / "other-vault"
    other.mkdir()

    response = client.put("/api/vault", json={"path": str(other)})
    assert response.status_code == 200
    assert response.json()["restart_required"] is True

    # The running instance keeps its current vault until restart.
    assert client.get("/api/vault").json()["path"] != str(other)
    assert client.get("/api/settings").json()["vault_path"] != str(other)


def test_graph_endpoint(client) -> None:
    global_view = client.get("/api/graph", params={"scope": "global"})
    assert global_view.status_code == 200
    assert len(global_view.json()["nodes"]) == 3

    local_view = client.get(
        "/api/graph",
        params={"scope": "local", "path": "工作/项目.md", "depth": 1},
    )
    assert local_view.status_code == 200
    body = local_view.json()
    assert body["scope"] == "local"
    assert body["center"] > 0
    assert len(body["nodes"]) >= 2

    missing = client.get("/api/graph", params={"scope": "local"})
    assert missing.status_code == 400


def test_anchor_endpoints(client) -> None:
    requirement = client.get("/api/docs/by-path", params={"path": "工作/需求.md"}).json()
    doc_id = requirement["id"]

    resolved = client.get(
        f"/api/docs/{doc_id}/resolve-anchor",
        params={"anchor": "^blk-100"},
    )
    assert resolved.status_code == 200
    body = resolved.json()
    assert body["kind"] == "block"
    assert body["resolved"] is True
    assert body["line"] == 7
    assert body["text"] == "块内容"

    anchors = client.get(
        f"/api/docs/{doc_id}/anchors",
        params={"kind": "block"},
    ).json()
    assert any(item["key"] == "blk-100" for item in anchors["items"])

    backlinks = client.get(f"/api/docs/{doc_id}/blocks/blk-100/backlinks")
    assert backlinks.status_code == 200
    assert any(item["path"] == "工作/项目.md" for item in backlinks.json()["items"])

    link = client.get(
        "/api/docs/resolve-link",
        params={"source": "工作/项目.md", "target": "需求#^blk-100"},
    )
    assert link.status_code == 200
    assert link.json()["resolved"] is True
    assert link.json()["path"] == "工作/需求.md"
    assert link.json()["anchor"] == "^blk-100"

    missing = client.get(
        f"/api/docs/{doc_id}/resolve-anchor",
        params={"anchor": "不存在"},
    ).json()
    assert missing["kind"] == "missing"
    assert missing["resolved"] is False


def test_document_and_links_endpoints(client) -> None:
    document = client.get("/api/docs/by-path", params={"path": "工作/项目.md"})
    assert document.status_code == 200
    doc_id = document.json()["id"]

    links = client.get(f"/api/docs/{doc_id}/links")
    assert links.status_code == 200
    assert any(item["path"] == "工作/需求.md" for item in links.json()["outgoing"])

    missing = client.get("/api/docs/99999")
    assert missing.status_code == 404
