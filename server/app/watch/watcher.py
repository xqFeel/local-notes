from __future__ import annotations

import logging
import threading
import time
from collections import deque
from collections.abc import Callable
from pathlib import Path

from watchdog.events import FileSystemEvent, FileSystemEventHandler
from watchdog.observers import Observer

from app.config import Settings
from app.vault.paths import is_markdown_name

logger = logging.getLogger(__name__)

STORM_WINDOW_SECONDS = 5.0
STORM_THRESHOLD = 500


class VaultWatcher:
    def __init__(
        self,
        vault: Path,
        settings: Settings,
        *,
        on_paths: Callable[[set[Path]], None],
        on_reconcile: Callable[[], object],
    ) -> None:
        self.vault = vault
        self.settings = settings
        self.on_paths = on_paths
        self.on_reconcile = on_reconcile

        self._lock = threading.Lock()
        self._pending: dict[Path, float] = {}
        self._events: deque[float] = deque()
        self._storm = False
        self._stop = threading.Event()

        self._observer: Observer | None = None
        self._thread = threading.Thread(target=self._loop, name="vault-watcher", daemon=True)
        self._started = False

    def start(self) -> None:
        self._observer = Observer()
        self._observer.schedule(_Handler(self), str(self.vault), recursive=True)
        self._observer.start()
        self._thread.start()
        self._started = True
        logger.info("watching %s", self.vault)

    def stop(self) -> None:
        if not self._started:
            return
        self._started = False
        self._stop.set()
        if self._observer is not None:
            self._observer.stop()
            self._observer.join(timeout=2)
        self._thread.join(timeout=2)

    # ---- event intake ---------------------------------------------------
    def record(self, raw_path: str | Path) -> None:
        path = Path(raw_path)
        if self._ignored(path):
            return

        now = time.monotonic()
        with self._lock:
            self._pending[path] = now
            self._events.append(now)
            self._trim_events(now)
            if len(self._events) >= STORM_THRESHOLD:
                logger.warning("file event storm detected; scheduling reconciliation")
                self._storm = True
                self._pending.clear()

    def _ignored(self, path: Path) -> bool:
        try:
            relative = path.resolve().relative_to(self.vault.resolve())
        except (OSError, ValueError):
            return True

        parts = relative.parts
        ignored = self.settings.ignore_dir_names | {".notes"}
        if any(part in ignored for part in parts):
            return True
        if any(part == "assets" for part in parts[:-1]):
            return True
        return not is_markdown_name(path.name)

    def _trim_events(self, now: float) -> None:
        cutoff = now - STORM_WINDOW_SECONDS
        while self._events and self._events[0] < cutoff:
            self._events.popleft()

    # ---- debounce loop --------------------------------------------------
    def _loop(self) -> None:
        debounce = max(0.05, self.settings.watch_debounce_ms / 1000)
        reconcile_seconds = self.settings.reconcile_seconds
        last_reconcile = time.monotonic()

        while not self._stop.is_set():
            time.sleep(0.1)
            now = time.monotonic()

            with self._lock:
                reconcile = self._storm
                if reconcile:
                    self._storm = False
                elif reconcile_seconds > 0 and now - last_reconcile >= reconcile_seconds:
                    reconcile = True
                if reconcile:
                    last_reconcile = now
                    self._pending.clear()

                due = [path for path, stamp in self._pending.items() if now - stamp >= debounce]
                for path in due:
                    self._pending.pop(path, None)

            if reconcile:
                try:
                    self.on_reconcile()
                except Exception:
                    logger.exception("reconciliation failed")

            if due:
                try:
                    self.on_paths(set(due))
                except Exception:
                    logger.exception("indexing changed paths failed")


class _Handler(FileSystemEventHandler):
    def __init__(self, watcher: VaultWatcher) -> None:
        self.watcher = watcher

    def on_created(self, event: FileSystemEvent) -> None:
        if not event.is_directory:
            self.watcher.record(event.src_path)

    def on_modified(self, event: FileSystemEvent) -> None:
        if not event.is_directory:
            self.watcher.record(event.src_path)

    def on_deleted(self, event: FileSystemEvent) -> None:
        if not event.is_directory:
            self.watcher.record(event.src_path)

    def on_moved(self, event: FileSystemEvent) -> None:
        if not event.is_directory:
            self.watcher.record(event.src_path)
            if getattr(event, "dest_path", None):
                self.watcher.record(event.dest_path)
