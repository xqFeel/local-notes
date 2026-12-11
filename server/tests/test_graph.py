from __future__ import annotations

import pytest

from app.config import Settings
from app.graph.service import global_graph, local_graph
from app.index import repository
from app.index.builder import IndexService
from app.index.schema import connect, ensure_schema


@pytest.fixture
def indexed(tmp_path):
    vault = tmp_path / "vault"
    (vault / "工作").mkdir(parents=True)
    (vault / "工作" / "项目.md").write_text(
        "---\nnote_id: project-0001\n---\n# 项目\n\n[需求](需求.md) 和 [缺失](缺失.md)\n",
        encoding="utf-8",
    )
    (vault / "工作" / "需求.md").write_text(
        "---\nnote_id: requirement-0002\n---\n# 需求\n\n内容\n",
        encoding="utf-8",
    )
    (vault / "收件箱.md").write_text(
        "---\nnote_id: inbox-0003\n---\n[项目](工作/项目.md)\n",
        encoding="utf-8",
    )

    settings = Settings(vault=vault, app_dir=tmp_path / "app", index_on_startup=False)
    service = IndexService(tmp_path / "app" / "index" / "notes.db", vault, settings)
    service.scan()

    connection = connect(service.db_path)
    ensure_schema(connection)
    try:
        yield connection, vault
    finally:
        connection.close()


def test_local_graph_depth_and_edges(indexed) -> None:
    connection, _ = indexed
    project = repository.get_document_by_path(connection, "工作/项目.md")
    requirement = repository.get_document_by_path(connection, "工作/需求.md")
    assert project is not None and requirement is not None

    graph = local_graph(connection, project["id"], depth=1)
    assert graph is not None
    assert graph["center"] == project["id"]
    ids = {node["id"] for node in graph["nodes"]}
    assert {project["id"], requirement["id"]} <= ids

    assert any(
        edge["source"] == project["id"] and edge["target"] == requirement["id"]
        for edge in graph["edges"]
    )

    deeper = local_graph(connection, requirement["id"], depth=2)
    assert deeper is not None
    # Local graphs follow outgoing links only; this note has no outgoing links.
    assert len(deeper["nodes"]) == 1


def test_local_graph_limit_and_unresolved(indexed) -> None:
    connection, _ = indexed
    project = repository.get_document_by_path(connection, "工作/项目.md")
    assert project is not None

    limited = local_graph(connection, project["id"], depth=2, limit=1)
    assert limited is not None
    assert limited["truncated"] is True
    assert len(limited["nodes"]) == 1

    with_ghosts = local_graph(
        connection,
        project["id"],
        depth=1,
        include_unresolved=True,
    )
    assert with_ghosts is not None
    assert any(node["kind"] == "unresolved" for node in with_ghosts["nodes"])
    assert any(edge["resolved"] is False for edge in with_ghosts["edges"])


def test_global_graph_filters_and_limit(indexed) -> None:
    connection, _ = indexed

    full = global_graph(connection)
    assert len(full["nodes"]) == 3
    assert full["truncated"] is False

    truncated = global_graph(connection, limit=1)
    assert truncated["truncated"] is True
    assert len(truncated["nodes"]) == 1

    filtered = global_graph(connection, folder="工作")
    assert len(filtered["nodes"]) == 2

    missing = local_graph(connection, 99999)
    assert missing is None
