from __future__ import annotations

from fastapi import APIRouter

from app import __version__

router = APIRouter(tags=["health"])


@router.get("/health")
def health() -> dict[str, str]:
    return {
        "status": "ok",
        "version": __version__,
        # Indexing is introduced in M2; the shape stays stable from day one.
        "index_state": "idle",
    }
