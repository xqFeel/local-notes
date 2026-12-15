from __future__ import annotations

import mimetypes
import subprocess
import sys
from pathlib import Path
from typing import Any
from urllib.parse import quote

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel

from app.config import get_settings
from app.vault import writer
from app.vault.paths import PathError, ensure_markdown_path, normalize_rel_path, resolve_in_vault

router = APIRouter(tags=["assets"])


class RevealRequest(BaseModel):
    path: str


def _error(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message})


@router.post("/assets", status_code=201)
async def upload_asset(
    note_path: str = Form(...),
    file: UploadFile = File(...),  # noqa: B008 - FastAPI dependency marker
) -> dict[str, Any]:
    settings = get_settings()
    try:
        rel = ensure_markdown_path(note_path)
        note = resolve_in_vault(settings.vault, rel)
    except PathError as exc:
        raise _error(403, "PATH_OUTSIDE_VAULT", str(exc)) from exc

    if not note.is_file():
        raise _error(404, "NOT_FOUND", f"note not found: {rel}")

    data = await file.read()
    max_bytes = settings.max_asset_mb * 1024 * 1024
    if len(data) > max_bytes:
        raise _error(413, "PAYLOAD_TOO_LARGE", f"asset exceeds {settings.max_asset_mb} MB")

    try:
        destination = writer.save_asset(note, file.filename, file.content_type, data)
    except ValueError as exc:
        raise _error(415, "UNSUPPORTED_MEDIA", str(exc)) from exc

    destination_rel = destination.relative_to(settings.vault.resolve()).as_posix()
    return {
        "path": destination_rel,
        "url": f"/api/assets?path={quote(destination_rel)}",
        "size": len(data),
    }


@router.post("/assets/reveal")
def reveal_asset(payload: RevealRequest) -> dict[str, bool]:
    settings = get_settings()
    try:
        rel = normalize_rel_path(payload.path)
        target = resolve_in_vault(settings.vault, rel)
    except PathError as exc:
        raise _error(403, "PATH_OUTSIDE_VAULT", str(exc)) from exc

    if not target.exists():
        raise _error(404, "NOT_FOUND", f"asset not found: {rel}")

    try:
        if sys.platform.startswith("win"):
            if target.is_file():
                subprocess.Popen(["explorer", "/select,", str(target)])
            else:
                subprocess.Popen(["explorer", str(target)])
        elif sys.platform == "darwin":
            if target.is_file():
                subprocess.Popen(["open", "-R", str(target)])
            else:
                subprocess.Popen(["open", str(target)])
        else:
            folder = target if target.is_dir() else target.parent
            subprocess.Popen(["xdg-open", str(folder)])
    except OSError as exc:
        raise _error(500, "REVEAL_FAILED", str(exc)) from exc
    return {"opened": True}


ASSET_READ_SUFFIXES = writer.ALLOWED_IMAGE_SUFFIXES | {".css", ".js"}


@router.get("/assets")
def read_asset(path: str = Query(...)) -> FileResponse:
    settings = get_settings()
    try:
        rel = normalize_rel_path(path)
        target = resolve_in_vault(settings.vault, rel)
    except PathError as exc:
        raise _error(403, "PATH_OUTSIDE_VAULT", str(exc)) from exc

    if Path(rel).suffix.lower() not in ASSET_READ_SUFFIXES:
        raise _error(415, "UNSUPPORTED_MEDIA", "not an allowed asset type")
    if not target.is_file():
        raise _error(404, "NOT_FOUND", f"asset not found: {rel}")

    media_type = mimetypes.guess_type(target.name)[0] or "application/octet-stream"
    return FileResponse(target, media_type=media_type)
