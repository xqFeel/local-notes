from __future__ import annotations

import logging
import os
import re
import uuid
from pathlib import Path
from typing import Any
from urllib.parse import unquote

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field

from app.api.deps import get_index_service
from app.config import get_settings
from app.index.builder import IndexService
from app.vault import writer
from app.vault.paths import PathError, ensure_markdown_path, resolve_in_vault

router = APIRouter(tags=["files"])
logger = logging.getLogger(__name__)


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


NOTE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,64}$")


def _with_note_id(content: str) -> str:
    match = re.match(r"^---\r?\n([\s\S]*?)\r?\n(---|\.\.\.)(\r?\n|$)", content)
    if not match:
        return f"---\nnote_id: {uuid.uuid4()}\n---\n{content}"

    lines = match.group(1).splitlines()
    for line in lines:
        key, _, value = line.partition(":")
        if key.strip() == "note_id" and NOTE_ID_RE.fullmatch(value.strip().strip("\"'")):
            return content

    note_id = str(uuid.uuid4())
    body = "\n".join([f"note_id: {note_id}", *lines])
    return f"---\n{body}\n{match.group(2)}{match.group(3)}{content[match.end():]}"


ASSET_LINK_RE = re.compile(r"!?\[[^\]]*\]\((?:<([^>]+)>|([^)\s]+))\)")


def _referenced_assets(note: Path, content: str) -> list[Path]:
    assets_dir = (note.parent / "assets").resolve()
    found: list[Path] = []
    for match in ASSET_LINK_RE.finditer(content):
        raw = (match.group(1) or match.group(2) or "").strip()
        raw = raw.split("#", 1)[0]
        if not raw or raw.startswith(("http://", "https://", "mailto:", "data:")):
            continue
        if raw.lower().endswith((".md", ".markdown")):
            continue
        target = Path(unquote(raw))
        if not target.is_absolute():
            target = note.parent / target
        try:
            resolved = target.resolve()
        except OSError:
            continue
        if not resolved.is_relative_to(assets_dir):
            continue
        if resolved.is_file():
            found.append(resolved)
    return found


def _asset_used_elsewhere(vault: Path, asset: Path) -> bool:
    name = asset.name
    for path in vault.rglob("*"):
        if path.suffix.lower() not in (".md", ".markdown") or not path.is_file():
            continue
        try:
            if name in path.read_text(encoding="utf-8", errors="ignore"):
                return True
        except OSError:
            continue
    return False


def _cleanup_assets(note: Path, content: str) -> None:
    settings = get_settings()
    vault = settings.vault.resolve()
    assets = _referenced_assets(note, content)
    for asset in assets:
        if not asset.exists() or _asset_used_elsewhere(vault, asset):
            continue
        try:
            asset.unlink()
        except OSError:
            continue
    assets_dir = note.parent / "assets"
    if assets_dir.is_dir():
        try:
            assets_dir.rmdir()
        except OSError:
            pass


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

    raw = payload.content.encode("utf-8")
    new_hash = writer.sha256_bytes(raw)
    if payload.base_hash:
        current = writer.sha256_bytes(target.read_bytes())
        if current != payload.base_hash:
            raise _error(409, "CONFLICT", "file changed on disk since it was opened")
        if current == new_hash:
            return _payload(rel, target, payload.content)
    else:
        try:
            if writer.sha256_bytes(target.read_bytes()) == new_hash:
                return _payload(rel, target, payload.content)
        except OSError:
            pass

    writer.atomic_write_text(target, payload.content)
    writer.remember_self_write(rel, new_hash)
    return _payload(rel, target, payload.content)


@router.post("/files", status_code=201)
def create_file(payload: FileCreate) -> dict[str, Any]:
    rel, target = _markdown_target(payload.path)
    if target.exists():
        raise _error(409, "CONFLICT", f"file already exists: {rel}")

    content = _with_note_id(payload.content)
    writer.atomic_write_text(target, content)
    return _payload(rel, target, content)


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
def delete_file(
    request: Request,
    path: str = Query(...),
    service: IndexService = Depends(get_index_service),
) -> None:
    rel, target = _markdown_target(path)
    if not target.exists():
        raise _error(404, "NOT_FOUND", f"file not found: {rel}")
    if not target.is_file():
        raise _error(400, "BAD_REQUEST", f"not a file: {rel}")

    try:
        content = target.read_text(encoding="utf-8", errors="replace")
    except OSError:
        content = ""
    target.unlink()
    _cleanup_assets(target, content)
    # Drop the index row right away instead of waiting for the watcher debounce,
    # so an immediate search cannot return the deleted document.
    changes: list[dict[str, str]] = []
    try:
        changes = service.index_paths({target})
    except Exception:  # pragma: no cover - the watcher will retry
        logger.exception("index update failed after deleting %s", rel)
    broadcaster = getattr(request.app.state, "broadcaster", None)
    if changes and broadcaster is not None:
        for change in changes:
            broadcaster.publish({"type": "file.changed", **change})
        broadcaster.publish({"type": "graph.invalidated"})
