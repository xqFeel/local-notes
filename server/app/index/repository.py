from __future__ import annotations

import json
import posixpath
import sqlite3
from datetime import UTC, datetime
from typing import Any

from app.vault.parser import PARSE_VERSION, casefold, normalize_heading, normalize_target
from app.vault.resolver import pick_candidate


def _now() -> str:
    return datetime.now(UTC).isoformat()


def _clean_target(raw: str) -> str:
    if "#" in raw:
        raw = raw.split("#", 1)[0]
    return normalize_target(raw)


def _delete_children(connection: sqlite3.Connection, doc_id: int) -> None:
    connection.execute("DELETE FROM docs_fts WHERE doc_id = ?", (doc_id,))
    connection.execute("DELETE FROM blocks WHERE doc_id = ?", (doc_id,))
    connection.execute("DELETE FROM links WHERE source_doc_id = ?", (doc_id,))
    connection.execute("DELETE FROM doc_tags WHERE doc_id = ?", (doc_id,))
    connection.execute("DELETE FROM headings WHERE doc_id = ?", (doc_id,))


def replace_document(
    connection: sqlite3.Connection,
    parsed: dict[str, Any],
    *,
    mtime_ns: int,
    size: int,
    content_hash: str,
) -> int:
    path = parsed["path"]
    stem_norm = casefold(parsed["stem"])
    indexed_at = _now()
    warnings_json = json.dumps(parsed.get("warnings", []), ensure_ascii=False)

    existing = connection.execute("SELECT id FROM documents WHERE path = ?", (path,)).fetchone()
    if existing:
        doc_id = int(existing["id"])
        connection.execute(
            """
            UPDATE documents
               SET stem = ?, stem_norm = ?, title = ?, frontmatter_title = ?,
                   body_text = ?, parse_warnings = ?, mtime_ns = ?, size = ?,
                   content_hash = ?, parse_version = ?, indexed_at = ?
             WHERE id = ?
            """,
            (
                parsed["stem"],
                stem_norm,
                parsed["title"],
                parsed["frontmatter_title"],
                parsed["body_text"],
                warnings_json,
                mtime_ns,
                size,
                content_hash,
                PARSE_VERSION,
                indexed_at,
                doc_id,
            ),
        )
        _delete_children(connection, doc_id)
    else:
        cursor = connection.execute(
            """
            INSERT INTO documents(
              path, stem, stem_norm, title, frontmatter_title, body_text,
              parse_warnings, mtime_ns, size, content_hash, parse_version, indexed_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                path,
                parsed["stem"],
                stem_norm,
                parsed["title"],
                parsed["frontmatter_title"],
                parsed["body_text"],
                warnings_json,
                mtime_ns,
                size,
                content_hash,
                PARSE_VERSION,
                indexed_at,
            ),
        )
        doc_id = int(cursor.lastrowid)

    for heading in parsed["headings"]:
        connection.execute(
            "INSERT INTO headings(doc_id, level, text, anchor_norm, line) VALUES (?, ?, ?, ?, ?)",
            (doc_id, heading["level"], heading["text"], heading["anchor_norm"], heading["line"]),
        )

    for link in parsed["links"]:
        connection.execute(
            """
            INSERT OR IGNORE INTO links(
              source_doc_id, target_raw, target_norm, anchor_raw, anchor_norm,
              kind, embed, resolved, line
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
            """,
            (
                doc_id,
                link["target_raw"],
                link["target_norm"],
                link["anchor_raw"],
                link["anchor_norm"],
                link["kind"],
                link["embed"],
                link["line"],
            ),
        )

    for tag in parsed["tags"]:
        name_norm = casefold(tag)
        connection.execute(
            "INSERT OR IGNORE INTO tags(name, name_norm) VALUES (?, ?)",
            (tag, name_norm),
        )
        tag_row = connection.execute(
            "SELECT id FROM tags WHERE name_norm = ?", (name_norm,)
        ).fetchone()
        if tag_row:
            connection.execute(
                "INSERT OR IGNORE INTO doc_tags(doc_id, tag_id) VALUES (?, ?)",
                (doc_id, tag_row["id"]),
            )

    for block in parsed["blocks"]:
        connection.execute(
            """
            INSERT OR IGNORE INTO blocks(doc_id, block_key, kind, text, line_start, line_end)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (
                doc_id,
                block["block_key"],
                block["kind"],
                block["text"],
                block["line_start"],
                block["line_end"],
            ),
        )

    connection.execute("DELETE FROM docs_fts WHERE doc_id = ?", (doc_id,))
    connection.execute(
        "INSERT INTO docs_fts(doc_id, title, body) VALUES (?, ?, ?)",
        (doc_id, parsed["title"], parsed["body_text"]),
    )

    resolve_outgoing_links(connection, doc_id, path)
    return doc_id


def delete_document(connection: sqlite3.Connection, path: str) -> bool:
    row = connection.execute("SELECT id FROM documents WHERE path = ?", (path,)).fetchone()
    if not row:
        return False
    doc_id = int(row["id"])
    connection.execute(
        "UPDATE links SET target_doc_id = NULL, resolved = 0 WHERE target_doc_id = ?",
        (doc_id,),
    )
    _delete_children(connection, doc_id)
    connection.execute("DELETE FROM documents WHERE id = ?", (doc_id,))
    return True


def resolve_target(
    connection: sqlite3.Connection,
    source_path: str,
    target_raw: str,
) -> tuple[int | None, list[str], int]:
    target = _clean_target(target_raw)
    if not target:
        return None, [], 0

    if "/" in target:
        source_dir = posixpath.dirname(source_path)
        candidates = [
            posixpath.normpath(posixpath.join(source_dir, target)),
            posixpath.normpath(target),
        ]
        for candidate in candidates:
            # Parent segments are fine as long as normalization stays inside the vault.
            if candidate == ".." or candidate.startswith("../"):
                continue
            # normalize_target() strips the extension, but documents keep it.
            for path_candidate in (f"{candidate}.md", f"{candidate}.markdown", candidate):
                row = connection.execute(
                    "SELECT id FROM documents WHERE path COLLATE NOCASE = ?",
                    (path_candidate,),
                ).fetchone()
                if row:
                    return int(row["id"]), [], 1
        return None, [], 0

    rows = connection.execute(
        "SELECT id, path FROM documents WHERE stem_norm = ? LIMIT 50",
        (casefold(target),),
    ).fetchall()
    candidates = [{"id": int(row["id"]), "path": row["path"]} for row in rows]
    picked = pick_candidate(source_path, candidates)
    paths = [item["path"] for item in candidates]
    if picked:
        return int(picked["id"]), paths, 1
    return None, paths, 0


def resolve_anchor(
    connection: sqlite3.Connection,
    target_doc_id: int | None,
    anchor_raw: str | None,
) -> tuple[int | None, str | None, int]:
    """Resolve a block (``^key``) or heading anchor inside the target document."""
    if target_doc_id is None or not anchor_raw:
        return None, None, 0

    anchor = anchor_raw.strip()
    if not anchor:
        return None, None, 0

    if anchor.startswith("^"):
        key = anchor[1:].strip()
        if not key:
            return None, "missing", 0
        row = connection.execute(
            "SELECT id FROM blocks WHERE doc_id = ? AND block_key = ? COLLATE NOCASE LIMIT 1",
            (target_doc_id, key),
        ).fetchone()
        if row:
            return int(row["id"]), "block", 1
        return None, "missing", 0

    row = connection.execute(
        "SELECT id FROM headings WHERE doc_id = ? AND anchor_norm = ? ORDER BY line LIMIT 1",
        (target_doc_id, normalize_heading(anchor)),
    ).fetchone()
    if row:
        return None, "heading", 1
    return None, "missing", 0


def resolve_outgoing_links(
    connection: sqlite3.Connection,
    doc_id: int,
    source_path: str,
) -> None:
    rows = connection.execute(
        "SELECT id, target_raw, anchor_raw FROM links WHERE source_doc_id = ?",
        (doc_id,),
    ).fetchall()
    for row in rows:
        target_id, candidates, resolved = resolve_target(connection, source_path, row["target_raw"])
        block_id, anchor_kind, anchor_resolved = resolve_anchor(
            connection, target_id, row["anchor_raw"]
        )
        connection.execute(
            """
            UPDATE links
               SET target_doc_id = ?, resolved = ?, candidates = ?,
                   target_block_id = ?, anchor_kind = ?, anchor_resolved = ?
             WHERE id = ?
            """,
            (
                target_id,
                resolved,
                json.dumps(candidates, ensure_ascii=False) if len(candidates) > 1 else None,
                block_id,
                anchor_kind,
                anchor_resolved,
                row["id"],
            ),
        )


def resolve_all_unresolved(connection: sqlite3.Connection) -> int:
    rows = connection.execute(
        """
        SELECT l.id, l.target_raw, l.anchor_raw, d.path AS source_path
          FROM links l
          JOIN documents d ON d.id = l.source_doc_id
         WHERE l.resolved = 0
            OR (l.anchor_raw IS NOT NULL AND l.anchor_resolved = 0)
        """
    ).fetchall()

    changed = 0
    for row in rows:
        target_id, candidates, resolved = resolve_target(
            connection, row["source_path"], row["target_raw"]
        )
        block_id, anchor_kind, anchor_resolved = resolve_anchor(
            connection, target_id, row["anchor_raw"]
        )
        connection.execute(
            """
            UPDATE links
               SET target_doc_id = ?, resolved = ?, candidates = ?,
                   target_block_id = ?, anchor_kind = ?, anchor_resolved = ?
             WHERE id = ?
            """,
            (
                target_id,
                resolved,
                json.dumps(candidates, ensure_ascii=False) if len(candidates) > 1 else None,
                block_id,
                anchor_kind,
                anchor_resolved,
                row["id"],
            ),
        )
        changed += 1
    return changed


def resolve_document_anchor(
    connection: sqlite3.Connection,
    doc_id: int,
    anchor: str,
) -> dict[str, Any]:
    block_id, anchor_kind, anchor_resolved = resolve_anchor(connection, doc_id, anchor)
    line: int | None = None
    text: str | None = None

    if anchor_kind == "block" and block_id is not None:
        row = connection.execute(
            "SELECT line_start, text FROM blocks WHERE id = ?", (block_id,)
        ).fetchone()
        if row:
            line = int(row["line_start"])
            text = row["text"]
    elif anchor_kind == "heading":
        row = connection.execute(
            """
            SELECT line FROM headings
             WHERE doc_id = ? AND anchor_norm = ?
             ORDER BY line LIMIT 1
            """,
            (doc_id, normalize_heading(anchor)),
        ).fetchone()
        line = int(row["line"]) if row else None

    return {
        "doc_id": doc_id,
        "anchor": anchor,
        "kind": anchor_kind,
        "resolved": bool(anchor_resolved),
        "line": line,
        "block_id": block_id,
        "text": text,
    }


def list_anchors(
    connection: sqlite3.Connection,
    doc_id: int,
    kind: str,
) -> dict[str, Any]:
    if kind == "block":
        rows = connection.execute(
            """
            SELECT block_key, kind, text, line_start
              FROM blocks WHERE doc_id = ?
             ORDER BY line_start
            """,
            (doc_id,),
        ).fetchall()
        items = [
            {
                "key": row["block_key"],
                "kind": row["kind"],
                "text": row["text"],
                "line": int(row["line_start"]),
            }
            for row in rows
        ]
    else:
        rows = connection.execute(
            """
            SELECT text, level, anchor_norm, line
              FROM headings WHERE doc_id = ?
             ORDER BY line
            """,
            (doc_id,),
        ).fetchall()
        items = [
            {
                "key": row["anchor_norm"],
                "text": row["text"],
                "level": int(row["level"]),
                "line": int(row["line"]),
            }
            for row in rows
        ]

    return {"doc_id": doc_id, "kind": kind, "items": items}


def block_backlinks(
    connection: sqlite3.Connection,
    doc_id: int,
    block_key: str,
) -> dict[str, Any] | None:
    block = connection.execute(
        """
        SELECT id FROM blocks
         WHERE doc_id = ? AND block_key = ? COLLATE NOCASE
         LIMIT 1
        """,
        (doc_id, block_key),
    ).fetchone()
    if block is None:
        return None

    rows = connection.execute(
        """
        SELECT l.source_doc_id, l.anchor_raw, l.line, d.title, d.path
          FROM links l
          JOIN documents d ON d.id = l.source_doc_id
         WHERE l.target_block_id = ?
         ORDER BY d.title COLLATE NOCASE
        """,
        (block["id"],),
    ).fetchall()

    return {
        "doc_id": doc_id,
        "block_key": block_key,
        "items": [
            {
                "doc_id": int(row["source_doc_id"]),
                "title": row["title"],
                "path": row["path"],
                "anchor": row["anchor_raw"],
                "line": row["line"],
            }
            for row in rows
        ],
    }


def _filters(tag: str | None, folder: str | None) -> tuple[str, list[Any]]:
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

    where = f" WHERE {' AND '.join(clauses)}" if clauses else ""
    return joins, params, where


def _highlight(text: str, query: str) -> str:
    index = text.find(query)
    if index < 0:
        return text
    end = index + len(query)
    return f"{text[:index]}<em>{text[index:end]}</em>{text[end:]}"


def search_documents(
    connection: sqlite3.Connection,
    query: str,
    *,
    limit: int = 20,
    offset: int = 0,
    tag: str | None = None,
    folder: str | None = None,
) -> dict[str, Any]:
    q = query.strip()
    if not q:
        return {"items": [], "total": 0, "took_ms": 0}

    limit = max(1, min(limit, 100))
    offset = max(0, offset)
    joins, filter_params, where = _filters(tag, folder)

    like = f"%{q}%"

    if len(q) >= 3:
        fts_query = '"' + q.replace('"', '""') + '"'
        extra = (" AND " + where.removeprefix(" WHERE ")) if where else ""
        match = f" WHERE docs_fts MATCH ?{extra}"
        title_rank = (
            "CASE WHEN d.stem LIKE ? THEN 0 "
            "WHEN d.title LIKE ? THEN 1 "
            "WHEN d.path LIKE ? THEN 2 ELSE 3 END"
        )
        sql = f"""
            SELECT d.id, d.title, d.path,
                   snippet(docs_fts, 2, '<em>', '</em>', '…', 12) AS snippet,
                   bm25(docs_fts) AS rank,
                   {title_rank} AS title_rank
              FROM docs_fts
              JOIN documents d ON d.id = docs_fts.doc_id
              {joins}
              {match}
             ORDER BY title_rank, rank
             LIMIT ? OFFSET ?
        """
        params = [like, like, like, fts_query, *filter_params, limit, offset]
        try:
            rows = connection.execute(sql, params).fetchall()
            count_sql = f"""
                SELECT COUNT(*) AS total
                  FROM docs_fts
                  JOIN documents d ON d.id = docs_fts.doc_id
                  {joins}
                  {match}
            """
            count_row = connection.execute(count_sql, [fts_query, *filter_params]).fetchone()
            total = int(count_row["total"])
            return {
                "items": [
                    {
                        "doc_id": int(row["id"]),
                        "title": row["title"],
                        "path": row["path"],
                        "snippet": row["snippet"],
                        "score": round(-float(row["rank"]), 4),
                    }
                    for row in rows
                ],
                "total": total,
                "took_ms": 0,
            }
        except sqlite3.OperationalError:
            pass

    extra = (" AND " + where.removeprefix(" WHERE ")) if where else ""
    match = f" WHERE (d.title LIKE ? OR d.body_text LIKE ?){extra}"
    sql = f"""
        SELECT d.id, d.title, d.path, substr(d.body_text, 1, 200) AS body,
               CASE WHEN d.stem LIKE ? THEN 0
                    WHEN d.title LIKE ? THEN 1
                    WHEN d.path LIKE ? THEN 2 ELSE 3 END AS title_rank
          FROM documents d
          {joins}
          {match}
         ORDER BY title_rank, d.title COLLATE NOCASE
         LIMIT ? OFFSET ?
    """
    params = [like, like, like, like, like, *filter_params, limit, offset]
    rows = connection.execute(sql, params).fetchall()
    count_sql = f"SELECT COUNT(*) AS total FROM documents d {joins} {match}"
    total = int(connection.execute(count_sql, [like, like, *filter_params]).fetchone()["total"])
    return {
        "items": [
            {
                "doc_id": int(row["id"]),
                "title": row["title"],
                "path": row["path"],
                "snippet": _highlight(row["body"] or "", q),
                "score": 0.0,
            }
            for row in rows
        ],
        "total": total,
        "took_ms": 0,
    }


def list_tags(connection: sqlite3.Connection) -> list[dict[str, Any]]:
    rows = connection.execute(
        """
        SELECT t.name, COUNT(dt.doc_id) AS count
          FROM tags t
          JOIN doc_tags dt ON dt.tag_id = t.id
         GROUP BY t.id
         ORDER BY count DESC, t.name COLLATE NOCASE
        """
    ).fetchall()
    return [{"name": row["name"], "count": int(row["count"])} for row in rows]


def documents_for_tag(
    connection: sqlite3.Connection,
    name: str,
    *,
    limit: int = 20,
    offset: int = 0,
) -> dict[str, Any]:
    name_norm = casefold(name.lstrip("#"))
    base = """
        FROM documents d
        JOIN doc_tags dt ON dt.doc_id = d.id
        JOIN tags t ON t.id = dt.tag_id
       WHERE t.name_norm = ?
    """
    rows = connection.execute(
        f"""
        SELECT d.id, d.title, d.path, substr(d.body_text, 1, 200) AS snippet
        {base}
        ORDER BY d.title COLLATE NOCASE
        LIMIT ? OFFSET ?
        """,
        (name_norm, max(1, min(limit, 100)), max(0, offset)),
    ).fetchall()
    total = int(
        connection.execute(f"SELECT COUNT(*) AS total {base}", (name_norm,)).fetchone()["total"]
    )
    return {
        "items": [
            {
                "doc_id": int(row["id"]),
                "title": row["title"],
                "path": row["path"],
                "snippet": row["snippet"] or "",
            }
            for row in rows
        ],
        "total": total,
    }


def get_document(connection: sqlite3.Connection, doc_id: int) -> dict[str, Any] | None:
    row = connection.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()
    if not row:
        return None
    return _document_payload(connection, row)


def get_document_by_path(connection: sqlite3.Connection, path: str) -> dict[str, Any] | None:
    row = connection.execute("SELECT * FROM documents WHERE path = ?", (path,)).fetchone()
    if not row:
        return None
    return _document_payload(connection, row)


def _document_payload(connection: sqlite3.Connection, row: sqlite3.Row) -> dict[str, Any]:
    doc_id = int(row["id"])
    tags = [
        item["name"]
        for item in connection.execute(
            """
            SELECT t.name FROM tags t
              JOIN doc_tags dt ON dt.tag_id = t.id
             WHERE dt.doc_id = ?
             ORDER BY t.name COLLATE NOCASE
            """,
            (doc_id,),
        ).fetchall()
    ]
    in_degree = int(
        connection.execute(
            "SELECT COUNT(*) AS c FROM links WHERE target_doc_id = ? AND resolved = 1",
            (doc_id,),
        ).fetchone()["c"]
    )
    out_degree = int(
        connection.execute(
            "SELECT COUNT(*) AS c FROM links WHERE source_doc_id = ? AND resolved = 1",
            (doc_id,),
        ).fetchone()["c"]
    )
    return {
        "id": doc_id,
        "path": row["path"],
        "stem": row["stem"],
        "title": row["title"],
        "mtime_ns": int(row["mtime_ns"]),
        "size": int(row["size"]),
        "tags": tags,
        "warnings": json.loads(row["parse_warnings"] or "[]"),
        "in_degree": in_degree,
        "out_degree": out_degree,
    }


def _anchor_line(
    connection: sqlite3.Connection,
    doc_id: int | None,
    anchor_raw: str | None,
    anchor_kind: str | None,
    target_block_id: int | None,
) -> int | None:
    if doc_id is None or not anchor_kind or anchor_kind == "missing":
        return None
    if anchor_kind == "block" and target_block_id is not None:
        row = connection.execute(
            "SELECT line_start FROM blocks WHERE id = ?", (target_block_id,)
        ).fetchone()
        return int(row["line_start"]) if row else None
    if anchor_kind == "heading" and anchor_raw:
        row = connection.execute(
            """
            SELECT line FROM headings
             WHERE doc_id = ? AND anchor_norm = ?
             ORDER BY line LIMIT 1
            """,
            (doc_id, normalize_heading(anchor_raw)),
        ).fetchone()
        return int(row["line"]) if row else None
    return None


def document_links(connection: sqlite3.Connection, doc_id: int) -> dict[str, Any]:
    outgoing = connection.execute(
        """
        SELECT l.target_doc_id, l.anchor_raw, l.line, l.resolved,
               l.target_block_id, l.anchor_kind, l.anchor_resolved,
               d.title, d.path
          FROM links l
          LEFT JOIN documents d ON d.id = l.target_doc_id
         WHERE l.source_doc_id = ?
         ORDER BY l.line
        """,
        (doc_id,),
    ).fetchall()
    incoming = connection.execute(
        """
        SELECT l.source_doc_id, l.anchor_raw, l.line,
               l.target_block_id, l.anchor_kind, l.anchor_resolved,
               d.title, d.path
          FROM links l
          JOIN documents d ON d.id = l.source_doc_id
         WHERE l.target_doc_id = ?
         ORDER BY d.title COLLATE NOCASE
        """,
        (doc_id,),
    ).fetchall()
    unresolved = connection.execute(
        """
        SELECT target_raw, anchor_raw, line, candidates
          FROM links
         WHERE source_doc_id = ? AND resolved = 0
         ORDER BY line
        """,
        (doc_id,),
    ).fetchall()

    outgoing_items = []
    for row in outgoing:
        target_id = int(row["target_doc_id"]) if row["target_doc_id"] else None
        outgoing_items.append(
            {
                "doc_id": target_id,
                "title": row["title"],
                "path": row["path"],
                "anchor": row["anchor_raw"],
                "anchor_kind": row["anchor_kind"],
                "anchor_resolved": bool(row["anchor_resolved"]),
                "anchor_line": _anchor_line(
                    connection,
                    target_id,
                    row["anchor_raw"],
                    row["anchor_kind"],
                    row["target_block_id"],
                ),
                "line": row["line"],
                "resolved": bool(row["resolved"]),
            }
        )

    incoming_items = []
    for row in incoming:
        incoming_items.append(
            {
                "doc_id": int(row["source_doc_id"]),
                "title": row["title"],
                "path": row["path"],
                "anchor": row["anchor_raw"],
                "anchor_kind": row["anchor_kind"],
                "anchor_resolved": bool(row["anchor_resolved"]),
                "anchor_line": _anchor_line(
                    connection,
                    doc_id,
                    row["anchor_raw"],
                    row["anchor_kind"],
                    row["target_block_id"],
                ),
                "line": row["line"],
                "resolved": True,
            }
        )

    return {
        "doc_id": doc_id,
        "outgoing": outgoing_items,
        "incoming": incoming_items,
        "unresolved": [
            {
                "target_raw": row["target_raw"],
                "anchor": row["anchor_raw"],
                "line": row["line"],
                "candidates": json.loads(row["candidates"]) if row["candidates"] else [],
            }
            for row in unresolved
        ],
    }
