from __future__ import annotations

import asyncio
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app import __version__
from app.api import assets, docs, files, flow_templates, flows, folders, graph, health, search, stats, tags, themes, tree
from app.api import index as index_api
from app.api import settings as settings_api
from app.api import ws as ws_api
from app.config import get_settings
from app.index.builder import IndexService
from app.vault import writer
from app.watch.broadcast import Broadcaster, ConnectionManager
from app.watch.watcher import VaultWatcher


def create_app() -> FastAPI:
    settings = get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        logging.basicConfig(level=settings.log_level.upper())
        settings.prepare()
        flow_templates.ensure_seeded(settings)

        loop = asyncio.get_running_loop()
        manager = ConnectionManager()
        broadcaster = Broadcaster(manager)
        broadcaster.bind(loop)
        app.state.ws_manager = manager
        app.state.broadcaster = broadcaster
        broadcast_task = asyncio.create_task(broadcaster.run(), name="ws-broadcast")

        service = IndexService(settings.index_db_path, settings.vault, settings)
        app.state.index_service = service

        def handle_paths(paths: set[Path]) -> None:
            changes = service.index_paths(paths)
            visible = False
            for change in changes:
                rel = change.get("path", "")
                target = settings.vault / rel
                if rel and writer.is_self_write(rel, target):
                    # Our own autosave write: already indexed above, but do not
                    # echo it back to the client as an external change.
                    continue
                visible = True
                broadcaster.publish({"type": "file.changed", **change})
            if visible:
                broadcaster.publish({"type": "graph.invalidated"})

        watcher = VaultWatcher(
            settings.vault,
            settings,
            on_paths=handle_paths,
            on_reconcile=service.start_scan,
        )
        app.state.watcher = watcher

        if settings.index_on_startup:
            service.start_scan()
        if settings.watch_enabled:
            watcher.start()

        logging.getLogger(__name__).info("vault ready at %s", settings.vault)
        try:
            yield
        finally:
            watcher.stop()
            broadcast_task.cancel()
            try:
                await broadcast_task
            except asyncio.CancelledError:
                pass

    application = FastAPI(title="custom-notes", version=__version__, lifespan=lifespan)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @application.exception_handler(HTTPException)
    async def http_exception_handler(_: Request, exc: HTTPException) -> JSONResponse:
        detail = exc.detail
        if isinstance(detail, dict) and "code" in detail:
            payload: dict = {"error": detail}
        else:
            payload = {"error": {"code": "HTTP_ERROR", "message": str(detail)}}
        return JSONResponse(status_code=exc.status_code, content=payload)

    application.include_router(health.router, prefix="/api")
    application.include_router(settings_api.router, prefix="/api")
    application.include_router(tree.router, prefix="/api")
    application.include_router(folders.router, prefix="/api")
    application.include_router(files.router, prefix="/api")
    application.include_router(flows.router, prefix="/api")
    application.include_router(flow_templates.router, prefix="/api")
    application.include_router(assets.router, prefix="/api")
    application.include_router(index_api.router, prefix="/api")
    application.include_router(search.router, prefix="/api")
    application.include_router(tags.router, prefix="/api")
    application.include_router(docs.router, prefix="/api")
    application.include_router(graph.router, prefix="/api")
    application.include_router(stats.router, prefix="/api")
    application.include_router(themes.router, prefix="/api")
    application.include_router(ws_api.router)

    dist = settings.web_dist
    if dist.is_dir():
        assets_dir = dist / "assets"
        if assets_dir.is_dir():
            application.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

        @application.get("/{full_path:path}", include_in_schema=False)
        def spa_fallback(full_path: str) -> FileResponse:
            if full_path.startswith(("api/", "ws")):
                raise HTTPException(
                    status_code=404,
                    detail={"code": "NOT_FOUND", "message": "not found"},
                )
            candidate = (dist / full_path).resolve()
            try:
                candidate.relative_to(dist.resolve())
            except ValueError as exc:
                raise HTTPException(
                    status_code=404,
                    detail={"code": "NOT_FOUND", "message": "not found"},
                ) from exc
            if full_path and candidate.is_file():
                return FileResponse(candidate)
            return FileResponse(dist / "index.html")

    else:

        @application.get("/", include_in_schema=False)
        def root() -> dict[str, str]:
            return {
                "status": "ok",
                "version": __version__,
                "message": (
                    "apps/web/dist not found. Run `pnpm run build` at the repo root, "
                    "or use the Vite dev server on port 9888."
                ),
            }

    return application


app = create_app()
