from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException, Query

from app.config import get_settings
from app.vault.paths import PathError
from app.vault.tree import build_tree

router = APIRouter(tags=["tree"])


@router.get("/tree")
def get_tree(path: str | None = Query(default=None)) -> dict[str, Any]:
    settings = get_settings()
    try:
        return build_tree(settings.vault, settings, path)
    except PathError as exc:
        raise HTTPException(
            status_code=403,
            detail={"code": "PATH_OUTSIDE_VAULT", "message": str(exc)},
        ) from exc
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=404,
            detail={"code": "NOT_FOUND", "message": "path not found"},
        ) from exc
    except NotADirectoryError as exc:
        raise HTTPException(
            status_code=400,
            detail={"code": "BAD_REQUEST", "message": "path is not a directory"},
        ) from exc
