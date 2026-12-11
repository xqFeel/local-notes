from __future__ import annotations

import sqlite3
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query

from app.api.deps import index_connection
from app.config import get_settings
from app.vault.paths import PathError, ensure_markdown_path, resolve_in_vault
from app.index.repository import (
    document_links,
    get_document,
    get_document_by_note_id,
    get_document_by_path,
    list_document_refs,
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


@router.get("/docs/attachments")
def document_attachments(
    path: str = Query(...),
) -> dict[str, Any]:
    settings = get_settings()
    try:
        rel = ensure_markdown_path(path)
        note = resolve_in_vault(settings.vault, rel)
    except PathError as exc:
        raise HTTPException(
            status_code=403,
            detail={"code": "PATH_OUTSIDE_VAULT", "message": str(exc)},
        ) from exc
    if not note.is_file():
        raise HTTPException(
            status_code=404,
            detail={"code": "NOT_FOUND", "message": f"note not found: {rel}"},
        )

    assets_dir = note.parent / "assets"
    if not assets_dir.is_dir():
        return {"path": rel, "assets_path": "", "items": []}

    try:
        content = note.read_text(encoding="utf-8", errors="replace")
    except OSError:
        content = ""

    vault = settings.vault.resolve()
    items = []
    for item in sorted(assets_dir.rglob("*")):
        if not item.is_file():
            continue
        try:
            item_rel = item.relative_to(vault).as_posix()
        except ValueError:
            continue
        items.append(
            {
                "name": item.name,
                "path": item_rel,
                "size": item.stat().st_size,
                "referenced": item.name in content,
            }
        )

    return {
        "path": rel,
        "assets_path": assets_dir.relative_to(vault).as_posix(),
        "items": items,
    }


@router.get("/docs/by-ref")
def document_by_ref(
    ref: str = Query(...),
    connection: sqlite3.Connection = Depends(index_connection),
) -> dict[str, Any]:
    document = get_document_by_note_id(connection, ref)
    if document is None:
        raise HTTPException(
            status_code=404,
            detail={"code": "NOT_FOUND", "message": f"document not found: {ref}"},
        )
    return document


@router.get("/docs/refs")
def document_refs(
    connection: sqlite3.Connection = Depends(index_connection),
) -> dict[str, Any]:
    return list_document_refs(connection)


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

    target_base = target.partition("#")[0]
    if not target_base:
        return {
            "resolved": True,
            "path": source_document["path"],
            "doc_id": int(source_document["id"]),
            "candidates": [],
        }

    target_id, candidates, resolved = resolve_target(connection, source, target_base)
    if not resolved or target_id is None:
        return {
            "resolved": False,
            "path": None,
            "doc_id": None,
            "candidates": candidates,
        }

    document = get_document(connection, target_id)
    if document is None:
        return {
            "resolved": False,
            "path": None,
            "doc_id": None,
            "candidates": candidates,
        }
    return {
        "resolved": True,
        "path": document["path"],
        "doc_id": target_id,
        "candidates": candidates,
    }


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
