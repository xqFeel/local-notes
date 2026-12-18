from __future__ import annotations

import re
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException
from fastapi.responses import PlainTextResponse

from app.config import get_settings

router = APIRouter(tags=["themes"])

BUILTIN_THEMES = [
    {"id": "light", "name": "浅色", "builtin": True},
    {"id": "dark", "name": "深色", "builtin": True},
    {"id": "light-yellow", "name": "浅黄", "builtin": True},
    {"id": "light-green", "name": "浅绿", "builtin": True},
    {"id": "light-pink", "name": "浅粉", "builtin": True},
    {"id": "light-purple", "name": "浅紫", "builtin": True},
    {"id": "light-blue", "name": "浅蓝", "builtin": True},
    {"id": "light-red", "name": "浅红", "builtin": True},
]
BUILTIN_IDS = {item["id"] for item in BUILTIN_THEMES}

THEME_ID_RE = re.compile(r"^[a-z0-9_-]+$")
THEME_NAME_RE = re.compile(r"/\*\s*@name:\s*(.+?)\s*\*/")
TOKEN_NAME_RE = re.compile(r"^--[a-z0-9-]+$")


def _error(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message})


def _theme_files() -> list[Path]:
    themes_dir = get_settings().themes_path
    if not themes_dir.is_dir():
        return []
    return sorted(
        (path for path in themes_dir.glob("*.css") if THEME_ID_RE.match(path.stem)),
        key=lambda path: path.stem,
    )


def _theme_name(path: Path) -> str:
    try:
        text = path.read_text(encoding="utf-8")
    except OSError:
        return path.stem
    match = THEME_NAME_RE.search(text)
    return match.group(1) if match else path.stem


def sanitize_theme_css(theme_id: str, text: str) -> str:
    """Allow only color-token declarations inside the theme's own selector."""
    if "@import" in text or "url(" in text:
        return ""

    pattern = re.compile(
        r"\[data-theme\s*=\s*['\"]?" + re.escape(theme_id) + r"['\"]?\]\s*\{([^}]*)\}",
        re.DOTALL,
    )
    match = pattern.search(text)
    if match is None:
        return ""

    declarations: list[str] = []
    for part in match.group(1).split(";"):
        if ":" not in part:
            continue
        name, value = part.split(":", 1)
        name = name.strip()
        value = value.strip()
        if any(char in value for char in "{};<>"):
            continue
        if name == "color-scheme":
            if value not in ("light", "dark", "normal", "light dark"):
                continue
        elif not TOKEN_NAME_RE.match(name):
            continue
        declarations.append(f"  {name}: {value};")

    if not declarations:
        return ""
    body = "\n".join(declarations)
    return f'[data-theme="{theme_id}"] {{\n{body}\n}}\n'


@router.get("/themes")
def list_themes() -> dict[str, Any]:
    items = list(BUILTIN_THEMES)
    for path in _theme_files():
        items.append({"id": path.stem, "name": _theme_name(path), "builtin": False})
    return {"items": items}


@router.get("/themes/{theme_id}.css")
def theme_css(theme_id: str) -> PlainTextResponse:
    if not THEME_ID_RE.match(theme_id):
        raise _error(400, "BAD_REQUEST", "invalid theme id")
    if theme_id in BUILTIN_IDS:
        raise _error(404, "NOT_FOUND", "built-in themes are bundled with the frontend")

    path = get_settings().themes_path / f"{theme_id}.css"
    if not path.is_file():
        raise _error(404, "NOT_FOUND", f"theme not found: {theme_id}")

    try:
        text = path.read_text(encoding="utf-8")
    except OSError as exc:
        raise _error(404, "NOT_FOUND", f"theme could not be read: {theme_id}") from exc

    css = sanitize_theme_css(theme_id, text)
    if not css:
        raise _error(422, "INVALID_THEME", "theme contains no allowed color tokens")
    return PlainTextResponse(css, media_type="text/css")
