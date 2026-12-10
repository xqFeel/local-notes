from __future__ import annotations

import sqlite3
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query

from app.api.deps import index_connection
from app.index.repository import (
    block_backlinks,
    document_links,
    get_document,
    get_document_by_path,
    list_anchors,
    resolve_document_anchor,
    resolve_target,
)

router = APIRouter(tags=["docs"])


def _require_document(connection: sqlite3.Connection, doc_id: int) -> dict[str, Any]:
    document = get_document(connection, doc_id)
    if document is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "NOT_FOUND", "message": f"document not found: {doc_id}"},
        )
    return document


@router.get("/docs/by-path")
def document_by_path(
    path: str = Query(...),
    connection: sqlite3.Connection = Depends(index_connection),
) -> dict[str, Any]:
    document = get_document_by_path(connection, path)
    if document is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "NOT_FOUND", "message": f"document not found: {path}"},
        )
    return document


@router.get("/docs/resolve-link")
def resolve_link(
    source: str = Query(...),
    target: str = Query(...),
    connection: sqlite3.Connection = Depends(index_connection),
) -> dict[str, Any]:
    source_document = get_document_by_path(connection, source)
    if source_document is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "NOT_FOUND", "message": f"document not found: {source}"},
        )

    target_base, _, anchor = target.partition("#")
    if not target_base:
        target_id: int | None = int(source_document["id"])
        resolved = 1
        candidates: list[str] = []
    else:
        target_id, candidates, resolved = resolve_target(connection, source, target_base)

    if not resolved or target_id is None:
        return {
            "resolved": False,
            "path": None,
            "doc_id": None,
            "anchor": anchor or None,
            "candidates": candidates,
        }

    document = get_document(connection, target_id)
    if document is None:
        return {
            "resolved": False,
            "path": None,
            "doc_id": None,
            "anchor": anchor or None,
            "candidates": candidates,
        }
    return {
        "resolved": True,
        "path": document["path"],
        "doc_id": target_id,
        "anchor": anchor or None,
        "candidates": candidates,
    }


@router.get("/docs/{doc_id}/resolve-anchor")
def resolve_anchor_endpoint(
    doc_id: int,
    anchor: str = Query(...),
    connection: sqlite3.Connection = Depends(index_connection),
) -> dict[str, Any]:
    _require_document(connection, doc_id)
    return resolve_document_anchor(connection, doc_id, anchor)


@router.get("/docs/{doc_id}/anchors")
def anchors(
    doc_id: int,
    kind: str = Query("block", pattern="^(block|heading)$"),
    connection: sqlite3.Connection = Depends(index_connection),
) -> dict[str, Any]:
    _require_document(connection, doc_id)
    return list_anchors(connection, doc_id, kind)


@router.get("/docs/{doc_id}/blocks/{block_key}/backlinks")
def block_backlinks_endpoint(
    doc_id: int,
    block_key: str,
    connection: sqlite3.Connection = Depends(index_connection),
) -> dict[str, Any]:
    _require_document(connection, doc_id)
    result = block_backlinks(connection, doc_id, block_key)
    if result is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "NOT_FOUND", "message": f"block not found: {block_key}"},
        )
    return result


@router.get("/docs/{doc_id}")
def document(
    doc_id: int,
    connection: sqlite3.Connection = Depends(index_connection),
) -> dict[str, Any]:
    return _require_document(connection, doc_id)


@router.get("/docs/{doc_id}/links")
def document_relations(
    doc_id: int,
    connection: sqlite3.Connection = Depends(index_connection),
) -> dict[str, Any]:
    _require_document(connection, doc_id)
    return document_links(connection, doc_id)
