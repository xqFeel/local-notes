from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field

from app.config import get_settings
from app.vault import writer
from app.vault.paths import PathError, normalize_rel_path, resolve_in_vault

router = APIRouter(tags=["flows"])

FLOW_SUFFIX = ".flow.json"
FLOW_KIND = "custom-notes.flow"
FLOW_SCHEMA_VERSION = 1


class FlowCreate(BaseModel):
    path: str
    flow: dict[str, Any]


class FlowSave(BaseModel):
    path: str
    flow: dict[str, Any]
    base_hash: str | None = None


class FlowRename(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    source: str = Field(alias="from")
    target: str = Field(alias="to")


def is_flow_name(name: str) -> bool:
    return name.lower().endswith(FLOW_SUFFIX)


def _error(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message})


def _flow_target(raw: str) -> tuple[str, Path]:
    try:
        rel = normalize_rel_path(raw)
    except PathError as exc:
        raise _error(400, "INVALID_PATH", str(exc)) from exc
    if not is_flow_name(rel):
        raise _error(400, "INVALID_PATH", f"not a flow file: {raw!r}")
    try:
        target = resolve_in_vault(get_settings().vault, rel)
    except PathError as exc:
        raise _error(403, "PATH_OUTSIDE_VAULT", str(exc)) from exc
    return rel, target


def _validate_flow(flow: Any) -> dict[str, Any]:
    if not isinstance(flow, dict):
        raise _error(400, "BAD_REQUEST", "flow must be an object")
    if flow.get("kind") != FLOW_KIND:
        raise _error(400, "BAD_REQUEST", "flow.kind must be custom-notes.flow")
    version = flow.get("schemaVersion")
    if not isinstance(version, int) or isinstance(version, bool) or version < 1:
        raise _error(400, "BAD_REQUEST", "flow.schemaVersion must be a positive integer")
    sequence = flow.get("sequence", 0)
    if not isinstance(sequence, int) or isinstance(sequence, bool) or sequence < 0:
        raise _error(400, "BAD_REQUEST", "flow.sequence must be a non-negative integer")
    for key in ("frames", "nodes", "edges"):
        if not isinstance(flow.get(key), list):
            raise _error(400, "BAD_REQUEST", f"flow.{key} must be a list")
    return flow


def _dump_flow(flow: dict[str, Any]) -> str:
    return json.dumps(flow, ensure_ascii=False, indent=2) + "\n"


def _payload(rel: str, target: Path, flow: dict[str, Any]) -> dict[str, Any]:
    text = _dump_flow(flow)
    data = text.encode("utf-8")
    return {
        "path": rel,
        "flow": flow,
        "hash": writer.sha256_bytes(data),
        "mtime_ns": target.stat().st_mtime_ns,
    }


@router.get("/flows")
def read_flow(path: str = Query(...)) -> dict[str, Any]:
    rel, target = _flow_target(path)
    if not target.exists():
        raise _error(404, "NOT_FOUND", f"flow not found: {rel}")
    if not target.is_file():
        raise _error(400, "BAD_REQUEST", f"not a file: {rel}")
    try:
        text, raw = writer.read_text(target)
        flow = json.loads(text)
    except UnicodeDecodeError as exc:
        raise _error(415, "UNSUPPORTED_MEDIA", "flow file is not valid UTF-8") from exc
    except json.JSONDecodeError as exc:
        raise _error(400, "FLOW_INVALID", f"flow file is not valid JSON: {exc.msg}") from exc
    _validate_flow(flow)
    return {
        "path": rel,
        "flow": flow,
        "hash": writer.sha256_bytes(raw),
        "mtime_ns": target.stat().st_mtime_ns,
    }


@router.post("/flows", status_code=201)
def create_flow(payload: FlowCreate) -> dict[str, Any]:
    rel, target = _flow_target(payload.path)
    if target.exists():
        raise _error(409, "CONFLICT", f"flow already exists: {rel}")
    flow = _validate_flow(payload.flow)
    writer.atomic_write_text(target, _dump_flow(flow))
    return _payload(rel, target, flow)


@router.put("/flows")
def write_flow(payload: FlowSave) -> dict[str, Any]:
    rel, target = _flow_target(payload.path)
    if not target.exists():
        raise _error(404, "NOT_FOUND", f"flow not found: {rel}")
    if not target.is_file():
        raise _error(400, "BAD_REQUEST", f"not a file: {rel}")
    flow = _validate_flow(payload.flow)
    if payload.base_hash:
        try:
            current = writer.sha256_bytes(target.read_bytes())
        except OSError as exc:
            raise _error(400, "BAD_REQUEST", str(exc)) from exc
        if current != payload.base_hash:
            raise _error(409, "CONFLICT", "flow changed on disk since it was opened")
    writer.atomic_write_text(target, _dump_flow(flow))
    return _payload(rel, target, flow)


@router.post("/flows/rename")
def rename_flow(payload: FlowRename) -> dict[str, str]:
    source_rel, source = _flow_target(payload.source)
    target_rel, target = _flow_target(payload.target)
    if not source.exists() or not source.is_file():
        raise _error(404, "NOT_FOUND", f"flow not found: {source_rel}")
    if source == target:
        raise _error(400, "BAD_REQUEST", "source and target are the same")
    if target.exists():
        raise _error(409, "CONFLICT", f"target already exists: {target_rel}")
    try:
        target.parent.mkdir(parents=True, exist_ok=True)
        os.replace(source, target)
    except OSError as exc:
        raise _error(400, "BAD_REQUEST", str(exc)) from exc
    return {"from": source_rel, "to": target_rel}


@router.delete("/flows", status_code=204)
def delete_flow(path: str = Query(...)) -> None:
    rel, target = _flow_target(path)
    if not target.exists():
        raise _error(404, "NOT_FOUND", f"flow not found: {rel}")
    if not target.is_file():
        raise _error(400, "BAD_REQUEST", f"not a file: {rel}")
    try:
        target.unlink()
    except OSError as exc:
        raise _error(400, "BAD_REQUEST", str(exc)) from exc
