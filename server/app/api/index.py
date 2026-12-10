from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException, Request

from app.api.deps import get_index_service

router = APIRouter(tags=["index"])


@router.get("/index/status")
def index_status(request: Request) -> dict[str, Any]:
    return get_index_service(request).status()


@router.post("/index/rebuild", status_code=202)
def rebuild_index(request: Request) -> dict[str, Any]:
    service = get_index_service(request)
    if not service.rebuild_async():
        raise HTTPException(
            status_code=409,
            detail={"code": "INDEX_BUSY", "message": "an index task is already running"},
        )
    return {"accepted": True, "state": "rebuilding"}
