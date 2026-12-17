from __future__ import annotations

import sqlite3
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app import preferences
from app.api.deps import index_connection
from app.config import get_settings

router = APIRouter(tags=["settings"])


class UIPreferences(BaseModel):
    sidebar_width: int | None = None
    graph_mode: str | None = None


class EditorPreferences(BaseModel):
    autosave: bool | None = None
    autosave_debounce_ms: int | None = None


class SettingsUpdate(BaseModel):
    theme: str | None = None
    last_doc_path: str | None = None
    ui: UIPreferences | None = None
    editor: EditorPreferences | None = None


class VaultUpdate(BaseModel):
    path: str


@router.get("/settings")
def read_settings() -> dict[str, Any]:
    settings = get_settings()
    data = preferences.load(settings)
    # The running instance is the source of truth; settings.json may hold a
    # pending vault switch that takes effect after restart.
    data["vault_path"] = str(settings.vault)
    return data


@router.put("/settings")
def update_settings(payload: SettingsUpdate) -> dict[str, Any]:
    settings = get_settings()
    data = preferences.load(settings)

    if payload.theme is not None:
        data["theme"] = payload.theme
    if payload.last_doc_path is not None:
        data["last_doc_path"] = payload.last_doc_path
    if payload.ui is not None:
        ui = dict(data.get("ui") or {})
        if payload.ui.sidebar_width is not None:
            ui["sidebar_width"] = payload.ui.sidebar_width
        if payload.ui.graph_mode is not None:
            ui["graph_mode"] = payload.ui.graph_mode
        data["ui"] = ui
    if payload.editor is not None:
        editor = dict(data.get("editor") or {})
        if payload.editor.autosave is not None:
            editor["autosave"] = payload.editor.autosave
        if payload.editor.autosave_debounce_ms is not None:
            editor["autosave_debounce_ms"] = max(100, payload.editor.autosave_debounce_ms)
        data["editor"] = editor

    return preferences.save(settings, data)


@router.get("/vault")
def read_vault(
    connection: sqlite3.Connection = Depends(index_connection),
) -> dict[str, Any]:
    settings = get_settings()
    count = connection.execute("SELECT COUNT(*) AS c FROM documents").fetchone()["c"]
    return {
        "path": str(settings.vault),
        "exists": settings.vault.is_dir(),
        "document_count": int(count),
    }


@router.put("/vault")
def switch_vault(payload: VaultUpdate) -> dict[str, Any]:
    settings = get_settings()
    candidate = Path(payload.path).expanduser()
    if not candidate.is_absolute():
        candidate = settings.vault.parent / candidate
    candidate = candidate.resolve()

    if not candidate.exists():
        raise HTTPException(
            status_code=400,
            detail={"code": "BAD_REQUEST", "message": f"vault does not exist: {candidate}"},
        )
    if not candidate.is_dir():
        raise HTTPException(
            status_code=400,
            detail={"code": "BAD_REQUEST", "message": f"vault is not a directory: {candidate}"},
        )

    # The watcher and index service are bound to the vault at startup, so a
    # switch is persisted and applied on restart.
    data = preferences.load(settings)
    data["vault_path"] = str(candidate)
    preferences.save(settings, data)
    return {"accepted": True, "rebuild_started": False, "restart_required": True}
