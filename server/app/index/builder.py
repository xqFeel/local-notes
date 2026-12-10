from __future__ import annotations

import logging
import os
import threading
import time
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from app.config import Settings
from app.index import repository
from app.index.schema import connect, ensure_schema, set_meta
from app.vault.parser import PARSE_VERSION, parse_markdown
from app.vault.paths import is_markdown_name
from app.vault.scanner import iter_markdown_files
from app.vault.writer import sha256_bytes

logger = logging.getLogger(__name__)

SCAN_STATES = ("scanning", "rebuilding")


def _now() -> str:
    return datetime.now(UTC).isoformat()


class IndexService:
    def __init__(self, db_path: Path, vault: Path, settings: Settings) -> None:
        self.db_path = db_path
        self.vault = vault
        self.settings = settings

        self._lock = threading.Lock()
        self._db_lock = threading.Lock()
        self._state = "idle"
        self._total = 0
        self._processed = 0
        self._errors: list[str] = []
        self._error_samples: list[str] = []
        self._started_at: str | None = None
        self._finished_at: str | None = None
        self._last_full_rebuild_at: str | None = None

    # ---- status ---------------------------------------------------------
    def status(self) -> dict[str, Any]:
        with self._lock:
            return {
                "state": self._state,
                "total": self._total,
                "processed": self._processed,
                "errors": self._errors.__len__(),
                "error_samples": list(self._error_samples),
                "started_at": self._started_at,
                "finished_at": self._finished_at,
                "last_full_rebuild_at": self._last_full_rebuild_at,
            }

    def _reserve(self, state: str) -> bool:
        with self._lock:
            if self._state in SCAN_STATES:
                return False
            self._state = state
            self._total = 0
            self._processed = 0
            self._errors = []
            self._error_samples = []
            self._started_at = _now()
            self._finished_at = None
            return True

    def _finish(self, state: str = "idle") -> None:
        with self._lock:
            self._state = state
            self._finished_at = _now()

    def _progress(self, *, total: int | None = None, processed: int | None = None) -> None:
        with self._lock:
            if total is not None:
                self._total = total
            if processed is not None:
                self._processed = processed

    def _record_error(self, message: str) -> None:
        with self._lock:
            self._errors.append(message)
            if len(self._error_samples) < 10:
                self._error_samples.append(message)

    # ---- public entry points -------------------------------------------
    def start_scan(self) -> bool:
        return self._start_async(self.scan, "index-scan")

    def rebuild_async(self) -> bool:
        return self._start_async(self.rebuild, "index-rebuild")

    def _start_async(self, target: Callable[[], Any], name: str) -> bool:
        with self._lock:
            if self._state in SCAN_STATES:
                return False
        thread = threading.Thread(target=target, name=name, daemon=True)
        thread.start()
        return True

    def scan(self) -> dict[str, Any]:
        return self._run("scanning", self._incremental_scan)

    def rebuild(self) -> dict[str, Any]:
        return self._run("rebuilding", self._full_rebuild)

    def _run(self, state: str, work: Callable[[], None]) -> dict[str, Any]:
        if not self._reserve(state):
            return self.status()
        try:
            work()
        except Exception as exc:  # pragma: no cover - defensive
            logger.exception("index %s failed", state)
            self._record_error(str(exc))
            self._finish("error")
        else:
            self._finish("idle")
        return self.status()

    # ---- incremental scan ----------------------------------------------
    def _incremental_scan(self) -> None:
        with self._db_lock:
            self._incremental_scan_locked()

    def _incremental_scan_locked(self) -> None:
        connection = connect(self.db_path)
        ensure_schema(connection)
        try:
            set_meta(connection, "vault_path", str(self.vault))
            files = list(iter_markdown_files(self.vault, self.settings))
            self._progress(total=len(files), processed=0)

            existing = {
                row["path"]: row
                for row in connection.execute(
                    "SELECT id, path, mtime_ns, size, content_hash, parse_version "
                    "FROM documents"
                ).fetchall()
            }
            seen: set[str] = set()
            processed = 0
            pending_commits = 0

            for file in files:
                rel = file.relative_to(self.vault).as_posix()
                seen.add(rel)
                try:
                    if self._index_file_if_changed(connection, file, rel, existing.get(rel)):
                        pending_commits += 1
                        if pending_commits >= 50:
                            connection.commit()
                            pending_commits = 0
                except (OSError, UnicodeError) as exc:
                    self._record_error(f"{rel}: {exc}")
                processed += 1
                if processed % 25 == 0:
                    self._progress(processed=processed)

            for path in existing.keys() - seen:
                repository.delete_document(connection, path)

            connection.commit()
            repository.resolve_all_unresolved(connection)
            connection.commit()
            set_meta(connection, "last_full_scan_at", _now())
            connection.commit()
            self._progress(processed=len(files))
        finally:
            connection.close()

    def _index_file_if_changed(
        self,
        connection: Any,
        file: Path,
        rel: str,
        existing: Any,
    ) -> bool:
        stat = file.stat()
        if (
            existing is not None
            and int(existing["mtime_ns"]) == stat.st_mtime_ns
            and int(existing["size"]) == stat.st_size
            and int(existing["parse_version"]) == PARSE_VERSION
        ):
            return False

        data = file.read_bytes()
        digest = sha256_bytes(data)
        if (
            existing is not None
            and existing["content_hash"] == digest
            and int(existing["size"]) == stat.st_size
            and int(existing["parse_version"]) == PARSE_VERSION
        ):
            connection.execute(
                "UPDATE documents SET mtime_ns = ? WHERE id = ?",
                (stat.st_mtime_ns, existing["id"]),
            )
            return True

        text = data.decode("utf-8", errors="replace")
        parsed = parse_markdown(text, rel)
        repository.replace_document(
            connection,
            parsed,
            mtime_ns=stat.st_mtime_ns,
            size=stat.st_size,
            content_hash=digest,
        )
        return True

    def index_paths(self, paths: set[Path] | list[Path]) -> list[dict[str, str]]:
        """Index the given files immediately; returns per-path change records."""
        results: list[dict[str, str]] = []
        vault = self.vault.resolve()

        with self._db_lock:
            connection = connect(self.db_path)
            ensure_schema(connection)
            try:
                for raw in paths:
                    path = Path(raw)
                    try:
                        rel = path.resolve().relative_to(vault).as_posix()
                    except ValueError:
                        continue
                    if not is_markdown_name(path.name):
                        continue

                    row = connection.execute(
                        "SELECT id, mtime_ns, size, content_hash, parse_version "
                        "FROM documents WHERE path = ?",
                        (rel,),
                    ).fetchone()

                    try:
                        if path.exists() and path.is_file():
                            changed = self._index_file_if_changed(connection, path, rel, row)
                            if changed:
                                results.append(
                                    {"path": rel, "change": "modified" if row else "created"}
                                )
                        elif repository.delete_document(connection, rel):
                            results.append({"path": rel, "change": "deleted"})
                    except (OSError, UnicodeError) as exc:
                        self._record_error(f"{rel}: {exc}")

                connection.commit()
                repository.resolve_all_unresolved(connection)
                connection.commit()
            finally:
                connection.close()

        return results

    # ---- full rebuild ---------------------------------------------------
    def _full_rebuild(self) -> None:
        temp_path = self.db_path.with_name(self.db_path.name + ".rebuild")
        self._remove_db_files(temp_path)

        connection = connect(temp_path)
        try:
            ensure_schema(connection)
            set_meta(connection, "vault_path", str(self.vault))
            files = list(iter_markdown_files(self.vault, self.settings))
            self._progress(total=len(files), processed=0)

            for index, file in enumerate(files, start=1):
                rel = file.relative_to(self.vault).as_posix()
                try:
                    stat = file.stat()
                    data = file.read_bytes()
                    parsed = parse_markdown(data.decode("utf-8", errors="replace"), rel)
                    repository.replace_document(
                        connection,
                        parsed,
                        mtime_ns=stat.st_mtime_ns,
                        size=stat.st_size,
                        content_hash=sha256_bytes(data),
                    )
                    if index % 25 == 0:
                        connection.commit()
                except (OSError, UnicodeError) as exc:
                    self._record_error(f"{rel}: {exc}")
                if index % 25 == 0:
                    self._progress(processed=index)

            repository.resolve_all_unresolved(connection)
            set_meta(connection, "last_full_scan_at", _now())
            connection.commit()
            connection.execute("PRAGMA wal_checkpoint(TRUNCATE)")
            self._progress(processed=len(files))
        finally:
            connection.close()

        with self._db_lock:
            self._replace_database(temp_path)
        with self._lock:
            self._last_full_rebuild_at = _now()

    def _replace_database(self, temp_path: Path) -> None:
        self._remove_db_files(self.db_path, include_main=False)
        last_error: Exception | None = None
        for _ in range(5):
            try:
                os.replace(temp_path, self.db_path)
                return
            except OSError as exc:
                last_error = exc
                time.sleep(0.05)
        self._remove_db_files(temp_path)
        raise RuntimeError(f"could not replace index database: {last_error}")

    @staticmethod
    def _remove_db_files(path: Path, *, include_main: bool = True) -> None:
        suffixes = ("", "-wal", "-shm") if include_main else ("-wal", "-shm")
        for suffix in suffixes:
            candidate = Path(str(path) + suffix)
            if candidate.exists():
                try:
                    candidate.unlink()
                except OSError:
                    pass
