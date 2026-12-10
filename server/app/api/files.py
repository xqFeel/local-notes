from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field

from app.config import get_settings
from app.vault import writer
from app.vault.paths import PathError, ensure_markdown_path, resolve_in_vault

router = APIRouter(tags=["files"])


class FileWrite(BaseModel):
    path: str
    content: str
    base_hash: str | None = None


class FileCreate(BaseModel):
    path: str
    content: str = ""


class FileRename(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    source: str = Field(alias="from")
    target: str = Field(alias="to")


def _error(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message})


def _markdown_target(raw: str) -> tuple[str, Path]:
    settings = get_settings()
    try:
        rel = ensure_markdown_path(raw)
    except PathError as exc:
        raise _error(400, "INVALID_PATH", str(exc)) from exc
    try:
        target = resolve_in_vault(settings.vault, rel)
    except PathError as exc:
        raise _error(403, "PATH_OUTSIDE_VAULT", str(exc)) from exc
    return rel, target


def _payload(rel: str, target: Path, text: str) -> dict[str, Any]:
    data = text.encode("utf-8")
    return {
        "path": rel,
        "content": text,
        "mtime_ns": target.stat().st_mtime_ns,
        "size": len(data),
        "hash": writer.sha256_bytes(data),
    }


@router.get("/files/content")
def read_content(path: str = Query(...)) -> dict[str, Any]:
    rel, target = _markdown_target(path)
    if not target.exists():
        raise _error(404, "NOT_FOUND", f"file not found: {rel}")
    if not target.is_file():
        raise _error(400, "BAD_REQUEST", f"not a file: {rel}")

    try:
        text, data = writer.read_text(target)
    except UnicodeDecodeError as exc:
        raise _error(415, "UNSUPPORTED_MEDIA", "file is not valid UTF-8") from exc

    return {
        "path": rel,
        "content": text,
        "mtime_ns": target.stat().st_mtime_ns,
        "size": len(data),
        "hash": writer.sha256_bytes(data),
    }


@router.put("/files/content")
def write_content(payload: FileWrite) -> dict[str, Any]:
    rel, target = _markdown_target(payload.path)
    if not target.exists():
        raise _error(404, "NOT_FOUND", f"file not found: {rel}")
    if not target.is_file():
        raise _error(400, "BAD_REQUEST", f"not a file: {rel}")

    if payload.base_hash:
        current = writer.sha256_bytes(target.read_bytes())
        if current != payload.base_hash:
            raise _error(409, "CONFLICT", "file changed on disk since it was opened")

    writer.atomic_write_text(target, payload.content)
    return _payload(rel, target, payload.content)


@router.post("/files", status_code=201)
def create_file(payload: FileCreate) -> dict[str, Any]:
    rel, target = _markdown_target(payload.path)
    if target.exists():
        raise _error(409, "CONFLICT", f"file already exists: {rel}")

    writer.atomic_write_text(target, payload.content)
    return _payload(rel, target, payload.content)


@router.post("/files/rename")
def rename_file(payload: FileRename) -> dict[str, str]:
    source_rel, source = _markdown_target(payload.source)
    target_rel, target = _markdown_target(payload.target)

    if not source.exists():
        raise _error(404, "NOT_FOUND", f"file not found: {source_rel}")
    if target.exists():
        raise _error(409, "CONFLICT", f"target already exists: {target_rel}")

    target.parent.mkdir(parents=True, exist_ok=True)
    os.replace(source, target)
    return {"from": source_rel, "to": target_rel}


@router.delete("/files", status_code=204)
def delete_file(path: str = Query(...)) -> None:
    rel, target = _markdown_target(path)
    if not target.exists():
        raise _error(404, "NOT_FOUND", f"file not found: {rel}")
    if not target.is_file():
        raise _error(400, "BAD_REQUEST", f"not a file: {rel}")

    target.unlink()
