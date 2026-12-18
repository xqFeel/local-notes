from __future__ import annotations

import json
import os
import tempfile
from pathlib import Path
from typing import Any

from app.config import Settings

DEFAULTS: dict[str, Any] = {
    "vault_path": None,
    "theme": "light-blue",
    "last_doc_path": None,
    "ui": {"sidebar_width": 280, "graph_mode": "local"},
    "editor": {"autosave": True, "autosave_debounce_ms": 1500},
}


def _path(settings: Settings) -> Path:
    return settings.app_dir / "settings.json"


def load(settings: Settings) -> dict[str, Any]:
    data: dict[str, Any] = json.loads(json.dumps(DEFAULTS))
    path = _path(settings)
    if path.exists():
        try:
            stored = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            stored = {}
        if isinstance(stored, dict):
            data.update(stored)
            if isinstance(stored.get("ui"), dict):
                data["ui"] = {**DEFAULTS["ui"], **stored["ui"]}
            if isinstance(stored.get("editor"), dict):
                data["editor"] = {**DEFAULTS["editor"], **stored["editor"]}
    if not data.get("vault_path"):
        data["vault_path"] = str(settings.vault)
    return data


def save(settings: Settings, data: dict[str, Any]) -> dict[str, Any]:
    path = _path(settings)
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=".settings-", suffix=".json", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            json.dump(data, handle, ensure_ascii=False, indent=2)
        os.replace(tmp_name, path)
    finally:
        if os.path.exists(tmp_name):
            os.unlink(tmp_name)
    return data
