from __future__ import annotations

import os
import shutil
from pathlib import Path

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field

from app.config import get_settings
from app.vault.paths import PathError, normalize_rel_path, resolve_in_vault

router = APIRouter(tags=["folders"])


class FolderCreate(BaseModel):
    path: str


class FolderRename(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    source: str = Field(alias="from")
    target: str = Field(alias="to")


def _error(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message})


def _folder_target(raw: str) -> tuple[str, Path]:
    try:
        rel = normalize_rel_path(raw)
    except PathError as exc:
        raise _error(400, "INVALID_PATH", str(exc)) from exc
    try:
        target = resolve_in_vault(get_settings().vault, rel)
    except PathError as exc:
        raise _error(403, "PATH_OUTSIDE_VAULT", str(exc)) from exc
    return rel, target


def _require_folder(rel: str, target: Path) -> None:
    if not target.exists():
        raise _error(404, "NOT_FOUND", f"folder not found: {rel}")
    if not target.is_dir():
        raise _error(400, "BAD_REQUEST", f"not a folder: {rel}")


@router.post("/folders", status_code=201)
def create_folder(payload: FolderCreate) -> dict[str, str]:
    rel, target = _folder_target(payload.path)
    if target.exists():
        raise _error(409, "CONFLICT", f"folder already exists: {rel}")
    try:
        target.mkdir(parents=True, exist_ok=False)
    except FileExistsError as exc:
        raise _error(409, "CONFLICT", f"folder already exists: {rel}") from exc
    except OSError as exc:
        raise _error(400, "BAD_REQUEST", str(exc)) from exc
    return {"path": rel}


@router.post("/folders/rename")
def rename_folder(payload: FolderRename) -> dict[str, str]:
    source_rel, source = _folder_target(payload.source)
    target_rel, target = _folder_target(payload.target)
    _require_folder(source_rel, source)

    if source == target:
        raise _error(400, "BAD_REQUEST", "source and target are the same")
    if target.exists():
        raise _error(409, "CONFLICT", f"target already exists: {target_rel}")
    if target.is_relative_to(source):
        raise _error(400, "BAD_REQUEST", "cannot move a folder into itself")

    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        os.replace(source, target)
    except OSError as exc:
        raise _error(400, "BAD_REQUEST", str(exc)) from exc
    return {"from": source_rel, "to": target_rel}


@router.delete("/folders", status_code=204)
def delete_folder(path: str = Query(...)) -> None:
    rel, target = _folder_target(path)
    _require_folder(rel, target)
    entries = list(target.iterdir())
    visible = [entry for entry in entries if entry.name != "assets"]
    if visible:
        raise _error(409, "FOLDER_NOT_EMPTY", f"folder is not empty: {rel}")

    assets_dir = target / "assets"
    if assets_dir.is_dir():
        try:
            shutil.rmtree(assets_dir)
        except OSError as exc:
            raise _error(400, "BAD_REQUEST", str(exc)) from exc

    try:
        target.rmdir()
    except OSError as exc:
        raise _error(400, "BAD_REQUEST", str(exc)) from exc
