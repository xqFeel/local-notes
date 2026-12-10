from __future__ import annotations

import sqlite3
from typing import Any

from fastapi import APIRouter, Depends, Query

from app.api.deps import index_connection
from app.index.repository import search_documents

router = APIRouter(tags=["search"])


@router.get("/search")
def search(
    q: str = Query(..., min_length=1),
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    tag: str | None = Query(default=None),
    folder: str | None = Query(default=None),
    connection: sqlite3.Connection = Depends(index_connection),
) -> dict[str, Any]:
    return search_documents(
        connection,
        q,
        limit=limit,
        offset=offset,
        tag=tag,
        folder=folder,
    )
