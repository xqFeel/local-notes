from __future__ import annotations

import logging
import sqlite3
from pathlib import Path

SCHEMA_VERSION = 4
logger = logging.getLogger(__name__)

DDL = """
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS documents (
  id                INTEGER PRIMARY KEY,
  path              TEXT NOT NULL UNIQUE,
  stem              TEXT NOT NULL,
  stem_norm         TEXT NOT NULL,
  note_id           TEXT,
  title             TEXT NOT NULL,
  frontmatter_title TEXT,
  body_text         TEXT NOT NULL DEFAULT '',
  parse_warnings    TEXT NOT NULL DEFAULT '[]',
  mtime_ns          INTEGER NOT NULL,
  size              INTEGER NOT NULL,
  content_hash      TEXT,
  parse_version     INTEGER NOT NULL DEFAULT 1,
  indexed_at        TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_documents_stem_norm ON documents(stem_norm);
CREATE INDEX IF NOT EXISTS idx_documents_path      ON documents(path);
CREATE UNIQUE INDEX IF NOT EXISTS idx_documents_note_id
  ON documents(note_id) WHERE note_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS links (
  id            INTEGER PRIMARY KEY,
  source_doc_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  target_doc_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,
  target_raw    TEXT NOT NULL,
  target_norm   TEXT NOT NULL,
  kind          TEXT NOT NULL DEFAULT 'markdown' CHECK (kind IN ('markdown')),
  resolved      INTEGER NOT NULL DEFAULT 0,
  candidates    TEXT,
  line          INTEGER,
  UNIQUE (source_doc_id, target_norm, kind, line)
);

CREATE INDEX IF NOT EXISTS idx_links_source      ON links(source_doc_id);
CREATE INDEX IF NOT EXISTS idx_links_target      ON links(target_doc_id);
CREATE INDEX IF NOT EXISTS idx_links_target_norm ON links(target_norm);
CREATE INDEX IF NOT EXISTS idx_links_unresolved  ON links(resolved, target_norm);

CREATE TABLE IF NOT EXISTS tags (
  id        INTEGER PRIMARY KEY,
  name      TEXT NOT NULL,
  name_norm TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS doc_tags (
  doc_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (doc_id, tag_id)
);

CREATE INDEX IF NOT EXISTS idx_doc_tags_tag ON doc_tags(tag_id);
"""

TABLES = ("docs_fts", "links", "doc_tags", "tags", "documents")


class SchemaVersionError(RuntimeError):
    pass


def connect(db_path: Path) -> sqlite3.Connection:
    db_path.parent.mkdir(parents=True, exist_ok=True)
    connection = sqlite3.connect(db_path, timeout=5)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA journal_mode = WAL")
    connection.execute("PRAGMA synchronous = NORMAL")
    connection.execute("PRAGMA foreign_keys = ON")
    connection.execute("PRAGMA busy_timeout = 5000")
    connection.execute("PRAGMA cache_size = -64000")
    connection.execute("PRAGMA temp_store = MEMORY")
    return connection


def _create_fts(connection: sqlite3.Connection) -> None:
    try:
        connection.execute(
            """
            CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(
              doc_id UNINDEXED,
              title,
              body,
              tokenize = 'trigram'
            )
            """
        )
    except sqlite3.OperationalError:
        logger.warning("FTS5 trigram is unavailable; falling back to unicode61")
        connection.execute(
            """
            CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(
              doc_id UNINDEXED,
              title,
              body,
              tokenize = 'unicode61'
            )
            """
        )


def _current_version(connection: sqlite3.Connection) -> int | None:
    exists = connection.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta'"
    ).fetchone()
    if not exists:
        return None
    row = connection.execute(
        "SELECT value FROM meta WHERE key = 'schema_version'"
    ).fetchone()
    return int(row["value"]) if row else None


def _reset_schema(connection: sqlite3.Connection) -> None:
    connection.execute("PRAGMA foreign_keys = OFF")
    for table in (*TABLES, "blocks", "headings", "meta"):
        connection.execute(f"DROP TABLE IF EXISTS {table}")
    connection.execute("PRAGMA foreign_keys = ON")


def ensure_schema(connection: sqlite3.Connection) -> None:
    version = _current_version(connection)
    if version is not None and version > SCHEMA_VERSION:
        raise SchemaVersionError(
            f"index schema version {version} is newer than {SCHEMA_VERSION}"
        )

    # The index is disposable. Any older schema is rebuilt from the vault.
    if version is not None and version < SCHEMA_VERSION:
        _reset_schema(connection)

    connection.executescript(DDL)
    _create_fts(connection)
    connection.execute(
        "INSERT INTO meta(key, value) VALUES ('schema_version', ?) "
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (str(SCHEMA_VERSION),),
    )
    connection.commit()


def get_meta(connection: sqlite3.Connection, key: str) -> str | None:
    row = connection.execute("SELECT value FROM meta WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else None


def set_meta(connection: sqlite3.Connection, key: str, value: str) -> None:
    connection.execute(
        "INSERT INTO meta(key, value) VALUES (?, ?) "
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (key, value),
    )


def clear_all(connection: sqlite3.Connection) -> None:
    for table in TABLES:
        connection.execute(f"DELETE FROM {table}")
    connection.commit()
