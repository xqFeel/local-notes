from __future__ import annotations

import sqlite3
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query

from app.api.deps import index_connection
from app.graph.service import global_graph, local_graph
from app.index.repository import get_document_by_path

router = APIRouter(tags=["graph"])


@router.get("/graph")
def graph(
    scope: str = Query("global", pattern="^(global|local)$"),
    doc: int | None = Query(default=None),
    path: str | None = Query(default=None),
    depth: int = Query(1, ge=0, le=50),
    limit: int = Query(2000, ge=1, le=5000),
    tag: str | None = Query(default=None),
    folder: str | None = Query(default=None),
    q: str | None = Query(default=None),
    include_unresolved: bool = Query(default=False),
    connection: sqlite3.Connection = Depends(index_connection),
) -> dict[str, Any]:
    if scope == "local":
        doc_id = doc
        if doc_id is None and path:
            document = get_document_by_path(connection, path)
            if document is None:
                raise HTTPException(
                    status_code=404,
                    detail={"code": "NOT_FOUND", "message": f"document not found: {path}"},
                )
            doc_id = int(document["id"])

        if doc_id is None:
            raise HTTPException(
                status_code=400,
                detail={"code": "BAD_REQUEST", "message": "local graph requires doc or path"},
            )

        result = local_graph(
            connection,
            doc_id,
            depth=depth,
            limit=limit,
            include_unresolved=include_unresolved,
        )
        if result is None:
            raise HTTPException(
                status_code=404,
                detail={"code": "NOT_FOUND", "message": f"document not found: {doc_id}"},
            )
        return result

    return global_graph(
        connection,
        limit=limit,
        tag=tag,
        folder=folder,
        query=q,
        include_unresolved=include_unresolved,
    )
