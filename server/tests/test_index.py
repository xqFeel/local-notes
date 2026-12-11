from __future__ import annotations

import pytest

from app.config import Settings
from app.index import repository
from app.index.builder import IndexService
from app.index.schema import connect, ensure_schema


@pytest.fixture
def vault(tmp_path):
    root = tmp_path / "vault"
    (root / "工作").mkdir(parents=True)
    (root / "工作" / "项目.md").write_text(
        """---
note_id: project-0001
title: 项目笔记
tags: [project]
---
# 项目笔记

参见 [需求](需求.md) 和 [缺失](缺失.md)。

行内 #计划
这是需要搜索的独特短语。
""",
        encoding="utf-8",
    )
    (root / "工作" / "需求.md").write_text(
        "---\nnote_id: requirement-0002\n---\n# 需求\n\n需求内容 设计文档 #需求标签\n",
        encoding="utf-8",
    )
    (root / "收件箱.md").write_text(
        "---\nnote_id: inbox-0003\n---\n[项目](工作/项目.md) 指向项目\n",
        encoding="utf-8",
    )
    return root


@pytest.fixture
def service(tmp_path, vault):
    settings = Settings(vault=vault, app_dir=tmp_path / "app", index_on_startup=False)
    return IndexService(tmp_path / "app" / "index" / "notes.db", vault, settings)


def test_scan_builds_documents_links_and_tags(service) -> None:
    status = service.scan()
    assert status["state"] == "idle"
    assert status["processed"] == 3
    assert status["errors"] == 0

    connection = connect(service.db_path)
    ensure_schema(connection)
    try:
        count = connection.execute("SELECT COUNT(*) AS c FROM documents").fetchone()["c"]
        assert count == 3

        project = repository.get_document_by_path(connection, "工作/项目.md")
        requirement = repository.get_document_by_path(connection, "工作/需求.md")
        assert project is not None and requirement is not None
        assert project["note_id"] == "project-0001"

        links = repository.document_links(connection, project["id"])
        resolved = [item for item in links["outgoing"] if item["resolved"]]
        assert {item["doc_id"] for item in resolved} == {requirement["id"]}
        assert len(links["unresolved"]) == 1
        assert links["unresolved"][0]["target_raw"] == "缺失.md"

        incoming = repository.document_links(connection, requirement["id"])["incoming"]
        assert {item["doc_id"] for item in incoming} == {project["id"]}

        assert set(project["tags"]) == {"project", "计划"}
        assert requirement["tags"] == ["需求标签"]
    finally:
        connection.close()


def test_search_and_tag_queries(service) -> None:
    service.scan()
    connection = connect(service.db_path)
    ensure_schema(connection)
    try:
        fts = repository.search_documents(connection, "独特短语")
        assert fts["total"] >= 1
        assert any(item["path"] == "工作/项目.md" for item in fts["items"])

        short = repository.search_documents(connection, "需求")
        assert short["total"] >= 1

        tags = repository.list_tags(connection)
        names = {item["name"] for item in tags}
        assert {"project", "计划", "需求标签"} <= names

        tagged = repository.documents_for_tag(connection, "project")
        assert tagged["total"] == 1
        assert tagged["items"][0]["path"] == "工作/项目.md"
    finally:
        connection.close()


def test_relative_parent_links_resolve_inside_vault(service, vault) -> None:
    (vault / "tools" / "servers").mkdir(parents=True)
    (vault / "project" / "labelstudio").mkdir(parents=True)
    (vault / "project" / "labelstudio" / "环境.md").write_text(
        "---\nnote_id: env-0004\n---\n# 环境\n", encoding="utf-8"
    )
    (vault / "tools" / "servers" / "jump.md").write_text(
        "---\nnote_id: jump-0005\n---\n"
        "[开发](../../project/labelstudio/环境.md)\n"
        "[越界](../../../outside.md)\n",
        encoding="utf-8",
    )

    service.scan()
    connection = connect(service.db_path)
    ensure_schema(connection)
    try:
        source = repository.get_document_by_path(connection, "tools/servers/jump.md")
        assert source is not None
        links = repository.document_links(connection, source["id"])
        assert any(
            item["path"] == "project/labelstudio/环境.md" and item["resolved"]
            for item in links["outgoing"]
        )
        assert any(item["target_raw"] == "../../../outside.md" for item in links["unresolved"])
    finally:
        connection.close()


def test_index_paths_updates_single_file(service, vault) -> None:
    service.scan()

    note = vault / "工作" / "需求.md"
    note.write_text(
        "---\nnote_id: requirement-0002\n---\n# 需求\n\n新增独特搜索词\n",
        encoding="utf-8",
    )
    changes = service.index_paths({note})
    assert changes == [{"path": "工作/需求.md", "change": "modified"}]

    connection = connect(service.db_path)
    ensure_schema(connection)
    try:
        found = repository.search_documents(connection, "新增独特搜索词")
        assert found["total"] >= 1
    finally:
        connection.close()

    note.unlink()
    changes = service.index_paths({note})
    assert changes == [{"path": "工作/需求.md", "change": "deleted"}]


def test_rebuild_and_incremental_delete(service, vault) -> None:
    service.scan()

    rebuilt = service.rebuild()
    assert rebuilt["state"] == "idle"
    assert rebuilt["last_full_rebuild_at"] is not None

    connection = connect(service.db_path)
    ensure_schema(connection)
    try:
        assert connection.execute("SELECT COUNT(*) AS c FROM documents").fetchone()["c"] == 3
    finally:
        connection.close()

    (vault / "工作" / "需求.md").unlink()
    status = service.scan()
    assert status["state"] == "idle"

    connection = connect(service.db_path)
    ensure_schema(connection)
    try:
        assert connection.execute("SELECT COUNT(*) AS c FROM documents").fetchone()["c"] == 2
        project = repository.get_document_by_path(connection, "工作/项目.md")
        assert project is not None
        links = repository.document_links(connection, project["id"])
        assert len(links["unresolved"]) == 2
        missing_targets = [item for item in links["outgoing"] if item["doc_id"] is None]
        assert len(missing_targets) == 2
    finally:
        connection.close()
