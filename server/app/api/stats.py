from __future__ import annotations

import sqlite3
from typing import Any

from fastapi import APIRouter, Depends

from app.api.deps import index_connection

router = APIRouter(tags=["stats"])


@router.get("/stats")
def stats(connection: sqlite3.Connection = Depends(index_connection)) -> dict[str, Any]:
    documents = int(
        connection.execute("SELECT COUNT(*) AS c FROM documents").fetchone()["c"]
    )
    tags = int(
        connection.execute(
            "SELECT COUNT(DISTINCT tag_id) AS c FROM doc_tags"
        ).fetchone()["c"]
    )
    links = int(
        connection.execute(
            "SELECT COUNT(*) AS c FROM links WHERE resolved = 1"
        ).fetchone()["c"]
    )
    unresolved = int(
        connection.execute(
            "SELECT COUNT(*) AS c FROM links WHERE resolved = 0"
        ).fetchone()["c"]
    )
    indexed_at = connection.execute(
        "SELECT MAX(indexed_at) AS value FROM documents"
    ).fetchone()["value"]
    return {
        "documents": documents,
        "tags": tags,
        "links": links,
        "unresolved": unresolved,
        "indexed_at": indexed_at,
    }
