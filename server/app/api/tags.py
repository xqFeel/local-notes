from __future__ import annotations

import sqlite3
from typing import Any

from fastapi import APIRouter, Depends, Query

from app.api.deps import index_connection
from app.index.repository import documents_for_tag, list_tags

router = APIRouter(tags=["tags"])


@router.get("/tags")
def tags(connection: sqlite3.Connection = Depends(index_connection)) -> dict[str, Any]:
    return {"items": list_tags(connection)}


@router.get("/tags/{name:path}/docs")
def tag_documents(
    name: str,
    limit: int = Query(20, ge=1, le=100),
    offset: int = Query(0, ge=0),
    connection: sqlite3.Connection = Depends(index_connection),
) -> dict[str, Any]:
    return documents_for_tag(connection, name, limit=limit, offset=offset)
