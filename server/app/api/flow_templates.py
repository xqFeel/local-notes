from __future__ import annotations

import json
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.config import Settings, get_settings
from app.vault import writer

router = APIRouter(tags=["flow-templates"])

TEMPLATE_SUFFIX = ".flow-template.json"
TEMPLATE_KIND = "custom-notes.flow-template"
TEMPLATE_SCHEMA_VERSION = 1
TEMPLATE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


class TemplateCreate(BaseModel):
    name: str
    description: str = ""
    sequence: int = 0
    frames: list[dict[str, Any]] = []
    nodes: list[dict[str, Any]] = []
    edges: list[dict[str, Any]] = []


class TemplateUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    sequence: int | None = None
    frames: list[dict[str, Any]] | None = None
    nodes: list[dict[str, Any]] | None = None
    edges: list[dict[str, Any]] | None = None


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _error(status: int, code: str, message: str) -> HTTPException:
    return HTTPException(status_code=status, detail={"code": code, "message": message})


def _templates_dir(settings: Settings) -> Path:
    return settings.vault / ".notes" / "flow-templates"


def _common_flow_template() -> dict[str, Any]:
    return {
        "kind": TEMPLATE_KIND,
        "schemaVersion": TEMPLATE_SCHEMA_VERSION,
        "id": "common-flow",
        "name": "公共流程",
        "description": "页面进入、用户操作、请求结果、结果处理四个通用阶段",
        "updatedAt": _now(),
        "sequence": 0,
        "frames": [
            {
                "id": "frame-entry",
                "title": "页面进入",
                "description": "公共流程 + 预留补充区域：路由进入、登录态、权限、重定向",
                "x": 0,
                "y": 0,
                "width": 520,
                "height": 340,
            },
            {
                "id": "frame-interaction",
                "title": "用户操作",
                "description": "公共流程 + 预留补充区域：输入、点击、校验、提交、loading",
                "x": 0,
                "y": 380,
                "width": 520,
                "height": 320,
            },
            {
                "id": "frame-result",
                "title": "请求结果",
                "description": "公共流程 + 预留补充区域：成功、业务错误、网络错误、重试",
                "x": 0,
                "y": 740,
                "width": 520,
                "height": 360,
            },
            {
                "id": "frame-handle",
                "title": "结果处理",
                "description": "公共流程 + 预留补充区域：更新状态、反馈、会话、跳转",
                "x": 0,
                "y": 1140,
                "width": 520,
                "height": 260,
            },
        ],
        "nodes": [
            {"id": "common-start", "kind": "ui", "label": "页面进入", "x": 30, "y": 70, "parentId": "frame-entry"},
            {"id": "common-access", "kind": "decision", "label": "访问条件 / 登录态通过?", "x": 50, "y": 150, "parentId": "frame-entry"},
            {"id": "common-redirect", "kind": "action", "label": "拦截 / 重定向", "x": 280, "y": 150, "parentId": "frame-entry"},
            {"id": "common-render", "kind": "ui", "label": "渲染页面", "x": 30, "y": 240, "parentId": "frame-entry"},
            {"id": "common-interaction", "kind": "action", "label": "用户操作 / 交互", "x": 30, "y": 70, "parentId": "frame-interaction"},
            {"id": "common-loading", "kind": "action", "label": "loading", "x": 30, "y": 170, "parentId": "frame-interaction"},
            {"id": "common-result", "kind": "decision", "label": "请求结果", "x": 50, "y": 70, "parentId": "frame-result"},
            {"id": "common-business", "kind": "action", "label": "业务错误 / 提示 / 重试", "x": 280, "y": 70, "parentId": "frame-result"},
            {"id": "common-network", "kind": "action", "label": "网络错误 / 超时 / 降级", "x": 280, "y": 180, "parentId": "frame-result"},
            {"id": "common-handle", "kind": "result", "label": "结果处理 / 状态更新 / 反馈 / 跳转", "x": 30, "y": 90, "parentId": "frame-handle"},
        ],
        "edges": [
            {"id": "common-e1", "source": "common-start", "target": "common-access", "type": "flow"},
            {"id": "common-e2", "source": "common-access", "target": "common-render", "type": "yes", "label": "Yes", "sourceHandle": "yes"},
            {"id": "common-e3", "source": "common-access", "target": "common-redirect", "type": "no", "label": "No", "sourceHandle": "no"},
            {"id": "common-e4", "source": "common-render", "target": "common-interaction", "type": "flow"},
            {"id": "common-e5", "source": "common-interaction", "target": "common-loading", "type": "flow"},
            {"id": "common-e6", "source": "common-loading", "target": "common-result", "type": "flow"},
            {"id": "common-e7", "source": "common-result", "target": "common-handle", "type": "yes", "label": "成功", "sourceHandle": "yes"},
            {"id": "common-e8", "source": "common-result", "target": "common-business", "type": "no", "label": "业务错误", "sourceHandle": "no"},
            {"id": "common-e9", "source": "common-result", "target": "common-network", "type": "error", "label": "网络错误", "sourceHandle": "no"},
            {"id": "common-e10", "source": "common-business", "target": "common-interaction", "type": "error", "label": "重试"},
            {"id": "common-e11", "source": "common-network", "target": "common-loading", "type": "error", "label": "重试 / 降级"},
        ],
    }


def _dump_template(template: dict[str, Any]) -> str:
    return json.dumps(template, ensure_ascii=False, indent=2) + "\n"


def _template_file(settings: Settings, template_id: str) -> Path:
    return _templates_dir(settings) / f"{template_id}{TEMPLATE_SUFFIX}"


def _validate_id(template_id: str) -> str:
    if not TEMPLATE_ID_RE.fullmatch(template_id):
        raise _error(400, "INVALID_ID", "invalid template id")
    return template_id


def _read_template(path: Path) -> dict[str, Any]:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise _error(400, "TEMPLATE_INVALID", f"invalid template file: {path.name}") from exc
    if not isinstance(data, dict):
        raise _error(400, "TEMPLATE_INVALID", f"invalid template file: {path.name}")
    template_id = data.get("id")
    if not isinstance(template_id, str) or not TEMPLATE_ID_RE.fullmatch(template_id):
        raise _error(400, "TEMPLATE_INVALID", f"invalid template id in {path.name}")
    for key in ("frames", "nodes", "edges"):
        if not isinstance(data.get(key), list):
            raise _error(400, "TEMPLATE_INVALID", f"template.{key} must be a list")
    return data


def ensure_seeded(settings: Settings) -> None:
    """Seed the initial common-flow template once per vault."""
    root = _templates_dir(settings)
    marker = root / ".initialized"
    if marker.exists():
        return
    root.mkdir(parents=True, exist_ok=True)
    seed_path = root / f"common-flow{TEMPLATE_SUFFIX}"
    if not seed_path.exists():
        writer.atomic_write_text(seed_path, _dump_template(_common_flow_template()))
    try:
        marker.write_text(_now() + "\n", encoding="utf-8")
    except OSError:
        pass


def _find_template(settings: Settings, template_id: str) -> Path:
    ensure_seeded(settings)
    path = _template_file(settings, _validate_id(template_id))
    if not path.exists() or not path.is_file():
        raise _error(404, "NOT_FOUND", f"template not found: {template_id}")
    return path


def _validate_name(name: str) -> str:
    value = name.strip()
    if not value:
        raise _error(400, "BAD_REQUEST", "模板名称不能为空")
    if len(value) > 120:
        raise _error(400, "BAD_REQUEST", "模板名称不能超过 120 个字符")
    return value


@router.get("/flow-templates")
def list_templates() -> dict[str, Any]:
    settings = get_settings()
    ensure_seeded(settings)
    root = _templates_dir(settings)
    templates: list[dict[str, Any]] = []
    if root.is_dir():
        for path in sorted(root.glob(f"*{TEMPLATE_SUFFIX}")):
            try:
                templates.append(_read_template(path))
            except HTTPException:
                continue
    templates.sort(key=lambda item: (item.get("updatedAt") or "", item.get("name") or ""), reverse=True)
    return {"templates": templates}


@router.get("/flow-templates/{template_id}")
def read_template(template_id: str) -> dict[str, Any]:
    settings = get_settings()
    path = _find_template(settings, template_id)
    return _read_template(path)


@router.post("/flow-templates", status_code=201)
def create_template(payload: TemplateCreate) -> dict[str, Any]:
    settings = get_settings()
    ensure_seeded(settings)
    template_id = f"tpl-{uuid.uuid4().hex[:12]}"
    path = _template_file(settings, template_id)
    template = {
        "kind": TEMPLATE_KIND,
        "schemaVersion": TEMPLATE_SCHEMA_VERSION,
        "id": template_id,
        "name": _validate_name(payload.name),
        "description": payload.description.strip(),
        "updatedAt": _now(),
        "sequence": max(0, payload.sequence),
        "frames": payload.frames,
        "nodes": payload.nodes,
        "edges": payload.edges,
    }
    writer.atomic_write_text(path, _dump_template(template))
    return template


@router.put("/flow-templates/{template_id}")
def update_template(template_id: str, payload: TemplateUpdate) -> dict[str, Any]:
    settings = get_settings()
    path = _find_template(settings, template_id)
    template = _read_template(path)
    if payload.name is not None:
        template["name"] = _validate_name(payload.name)
    if payload.description is not None:
        template["description"] = payload.description.strip()
    if payload.sequence is not None:
        template["sequence"] = max(0, payload.sequence)
    if payload.frames is not None:
        template["frames"] = payload.frames
    if payload.nodes is not None:
        template["nodes"] = payload.nodes
    if payload.edges is not None:
        template["edges"] = payload.edges
    template["updatedAt"] = _now()
    writer.atomic_write_text(path, _dump_template(template))
    return template


@router.delete("/flow-templates/{template_id}", status_code=204)
def delete_template(template_id: str) -> None:
    settings = get_settings()
    path = _find_template(settings, template_id)
    try:
        path.unlink()
    except OSError as exc:
        raise _error(400, "BAD_REQUEST", str(exc)) from exc
