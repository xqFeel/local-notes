from __future__ import annotations

import sqlite3
from typing import Any

from app.vault.parser import casefold


def _placeholders(count: int) -> str:
    return ",".join("?" for _ in range(count))


def _degrees(connection: sqlite3.Connection, ids: set[int] | list[int]) -> dict[int, int]:
    if not ids:
        return {}
    values = list(ids)
    ph = _placeholders(len(values))
    degrees: dict[int, int] = {}

    for row in connection.execute(
        f"""
        SELECT source_doc_id AS id, COUNT(*) AS c
          FROM links
         WHERE resolved = 1 AND source_doc_id IN ({ph})
         GROUP BY source_doc_id
        """,
        values,
    ).fetchall():
        degrees[int(row["id"])] = degrees.get(int(row["id"]), 0) + int(row["c"])

    for row in connection.execute(
        f"""
        SELECT target_doc_id AS id, COUNT(*) AS c
          FROM links
         WHERE resolved = 1 AND target_doc_id IN ({ph})
         GROUP BY target_doc_id
        """,
        values,
    ).fetchall():
        degrees[int(row["id"])] = degrees.get(int(row["id"]), 0) + int(row["c"])

    return degrees


def _tags(connection: sqlite3.Connection, ids: set[int] | list[int]) -> dict[int, list[str]]:
    if not ids:
        return {}
    values = list(ids)
    ph = _placeholders(len(values))
    result: dict[int, list[str]] = {}
    for row in connection.execute(
        f"""
        SELECT dt.doc_id, t.name
          FROM doc_tags dt
          JOIN tags t ON t.id = dt.tag_id
         WHERE dt.doc_id IN ({ph})
         ORDER BY t.name COLLATE NOCASE
        """,
        values,
    ).fetchall():
        result.setdefault(int(row["doc_id"]), []).append(row["name"])
    return result


def _nodes(connection: sqlite3.Connection, ids: set[int] | list[int]) -> dict[int, dict[str, Any]]:
    if not ids:
        return {}
    values = list(ids)
    ph = _placeholders(len(values))
    degrees = _degrees(connection, ids)
    tags = _tags(connection, ids)

    rows = connection.execute(
        f"SELECT id, title, path FROM documents WHERE id IN ({ph})",
        values,
    ).fetchall()

    return {
        int(row["id"]): {
            "id": int(row["id"]),
            "title": row["title"],
            "path": row["path"],
            "tags": tags.get(int(row["id"]), []),
            "degree": degrees.get(int(row["id"]), 0),
            "kind": "doc",
        }
        for row in rows
    }


def _edges(connection: sqlite3.Connection, ids: set[int] | list[int]) -> list[dict[str, Any]]:
    if len(ids) < 2:
        return []
    values = list(ids)
    ph = _placeholders(len(values))
    rows = connection.execute(
        f"""
        SELECT source_doc_id AS source, target_doc_id AS target,
               COUNT(*) AS weight, MIN(kind) AS kind, MIN(anchor_raw) AS anchor
          FROM links
         WHERE resolved = 1 AND target_doc_id IS NOT NULL
           AND source_doc_id IN ({ph}) AND target_doc_id IN ({ph})
         GROUP BY source_doc_id, target_doc_id
        """,
        [*values, *values],
    ).fetchall()

    return [
        {
            "source": int(row["source"]),
            "target": int(row["target"]),
            "kind": row["kind"],
            "weight": int(row["weight"]),
            "resolved": True,
            "anchor": row["anchor"],
        }
        for row in rows
    ]


def _unresolved(
    connection: sqlite3.Connection,
    ids: set[int] | list[int],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    if not ids:
        return [], []
    values = list(ids)
    ph = _placeholders(len(values))
    rows = connection.execute(
        f"""
        SELECT id, source_doc_id, target_raw, anchor_raw
          FROM links
         WHERE resolved = 0 AND source_doc_id IN ({ph})
        """,
        values,
    ).fetchall()

    nodes: list[dict[str, Any]] = []
    edges: list[dict[str, Any]] = []
    for row in rows:
        ghost_id = f"unresolved:{row['id']}"
        nodes.append(
            {
                "id": ghost_id,
                "title": row["target_raw"],
                "path": "",
                "tags": [],
                "degree": 1,
                "kind": "unresolved",
            }
        )
        edges.append(
            {
                "source": int(row["source_doc_id"]),
                "target": ghost_id,
                "kind": "wiki",
                "weight": 1,
                "resolved": False,
                "anchor": row["anchor_raw"],
            }
        )
    return nodes, edges


def local_graph(
    connection: sqlite3.Connection,
    center_id: int,
    *,
    depth: int = 1,
    limit: int = 2000,
    include_unresolved: bool = False,
) -> dict[str, Any] | None:
    center = connection.execute("SELECT id FROM documents WHERE id = ?", (center_id,)).fetchone()
    if not center:
        return None

    depth = max(1, min(int(depth), 3))
    limit = max(1, min(int(limit), 5000))

    visited: set[int] = {int(center_id)}
    frontier: set[int] = {int(center_id)}
    truncated = False

    for _ in range(depth):
        if not frontier:
            break
        values = list(frontier)
        ph = _placeholders(len(values))
        neighbors: set[int] = set()

        for row in connection.execute(
            f"""
            SELECT target_doc_id
              FROM links
             WHERE resolved = 1 AND target_doc_id IS NOT NULL
               AND source_doc_id IN ({ph})
            """,
            values,
        ).fetchall():
            neighbors.add(int(row["target_doc_id"]))

        for row in connection.execute(
            f"""
            SELECT source_doc_id
              FROM links
             WHERE resolved = 1 AND target_doc_id IN ({ph})
            """,
            values,
        ).fetchall():
            neighbors.add(int(row["source_doc_id"]))

        neighbors -= visited
        remaining = limit - len(visited)
        if len(neighbors) > remaining:
            neighbors = set(sorted(neighbors)[: max(0, remaining)])
            truncated = True

        visited |= neighbors
        frontier = neighbors

    nodes_map = _nodes(connection, visited)
    nodes = sorted(nodes_map.values(), key=lambda item: (-item["degree"], item["id"]))
    edges = _edges(connection, visited)

    if include_unresolved:
        ghost_nodes, ghost_edges = _unresolved(connection, visited)
        nodes.extend(ghost_nodes)
        edges.extend(ghost_edges)

    return {
        "scope": "local",
        "center": int(center_id),
        "nodes": nodes,
        "edges": edges,
        "truncated": truncated,
        "stats": {
            "node_count": len(nodes),
            "edge_count": len(edges),
            "total_matching": len(visited),
        },
    }


def global_graph(
    connection: sqlite3.Connection,
    *,
    limit: int = 2000,
    tag: str | None = None,
    folder: str | None = None,
    query: str | None = None,
    include_unresolved: bool = False,
) -> dict[str, Any]:
    limit = max(1, min(int(limit), 5000))

    joins = ""
    clauses: list[str] = []
    params: list[Any] = []

    if tag:
        joins += " JOIN doc_tags dt ON dt.doc_id = d.id JOIN tags t ON t.id = dt.tag_id"
        clauses.append("t.name_norm = ?")
        params.append(casefold(tag.lstrip("#")))

    if folder:
        normalized = folder.rstrip("/")
        clauses.append("(d.path = ? OR d.path LIKE ?)")
        params.extend([normalized, f"{normalized}/%"])

    if query:
        clauses.append("(d.title LIKE ? OR d.path LIKE ?)")
        like = f"%{query}%"
        params.extend([like, like])

    where = f" WHERE {' AND '.join(clauses)}" if clauses else ""

    total = int(
        connection.execute(
            f"SELECT COUNT(*) AS c FROM documents d {joins} {where}",
            params,
        ).fetchone()["c"]
    )

    rows = connection.execute(
        f"""
        SELECT d.id, d.title, d.path,
               (SELECT COUNT(*)
                  FROM links l
                 WHERE l.resolved = 1
                   AND (l.source_doc_id = d.id OR l.target_doc_id = d.id)) AS degree
          FROM documents d
          {joins}
          {where}
         ORDER BY degree DESC, d.title COLLATE NOCASE
         LIMIT ?
        """,
        [*params, limit],
    ).fetchall()

    ids = [int(row["id"]) for row in rows]
    nodes_map = _nodes(connection, set(ids))
    nodes = [nodes_map[doc_id] for doc_id in ids if doc_id in nodes_map]
    edges = _edges(connection, set(ids))

    if include_unresolved:
        ghost_nodes, ghost_edges = _unresolved(connection, set(ids))
        nodes.extend(ghost_nodes)
        edges.extend(ghost_edges)

    return {
        "scope": "global",
        "nodes": nodes,
        "edges": edges,
        "truncated": total > len(ids),
        "stats": {
            "node_count": len(nodes),
            "edge_count": len(edges),
            "total_matching": total,
        },
    }
