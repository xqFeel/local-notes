from __future__ import annotations

import logging
import sqlite3
from pathlib import Path

SCHEMA_VERSION = 3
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

CREATE TABLE IF NOT EXISTS headings (
  id          INTEGER PRIMARY KEY,
  doc_id      INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  level       INTEGER NOT NULL,
  text        TEXT NOT NULL,
  anchor_norm TEXT NOT NULL,
  line        INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_headings_doc    ON headings(doc_id);
CREATE INDEX IF NOT EXISTS idx_headings_anchor ON headings(doc_id, anchor_norm);

CREATE TABLE IF NOT EXISTS links (
  id            INTEGER PRIMARY KEY,
  source_doc_id INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  target_doc_id INTEGER REFERENCES documents(id) ON DELETE SET NULL,
  target_raw    TEXT NOT NULL,
  target_norm   TEXT NOT NULL,
  anchor_raw    TEXT,
  anchor_norm   TEXT,
  target_block_id INTEGER REFERENCES blocks(id) ON DELETE SET NULL,
  anchor_kind   TEXT,
  anchor_resolved INTEGER NOT NULL DEFAULT 0,
  kind          TEXT NOT NULL CHECK (kind IN ('wiki', 'markdown')),
  embed         INTEGER NOT NULL DEFAULT 0,
  resolved      INTEGER NOT NULL DEFAULT 0,
  candidates    TEXT,
  line          INTEGER,
  UNIQUE (source_doc_id, target_norm, anchor_norm, kind, line)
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

CREATE TABLE IF NOT EXISTS blocks (
  id         INTEGER PRIMARY KEY,
  doc_id     INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  block_key  TEXT NOT NULL,
  kind       TEXT NOT NULL,
  text       TEXT,
  line_start INTEGER NOT NULL,
  line_end   INTEGER NOT NULL,
  UNIQUE (doc_id, block_key)
);

CREATE INDEX IF NOT EXISTS idx_blocks_doc ON blocks(doc_id);
"""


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


def ensure_schema(connection: sqlite3.Connection) -> None:
    connection.executescript(DDL)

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

    version_row = connection.execute(
        "SELECT value FROM meta WHERE key = 'schema_version'"
    ).fetchone()
    if version_row is None:
        connection.execute(
            "INSERT INTO meta(key, value) VALUES ('schema_version', ?)",
            (str(SCHEMA_VERSION),),
        )
        connection.commit()
    else:
        version = int(version_row["value"])
        if version < SCHEMA_VERSION:
            _migrate(connection, version)
        elif version > SCHEMA_VERSION:
            raise SchemaVersionError(
                f"index schema version {version} is newer than {SCHEMA_VERSION}"
            )

    connection.execute(
        "CREATE INDEX IF NOT EXISTS idx_links_anchor "
        "ON links(anchor_resolved, anchor_norm)"
    )
    connection.commit()


def _column_names(connection: sqlite3.Connection, table: str) -> set[str]:
    return {row["name"] for row in connection.execute(f"PRAGMA table_info({table})")}


def _migrate(connection: sqlite3.Connection, version: int) -> None:
    if version < 2:
        columns = _column_names(connection, "links")
        if "target_block_id" not in columns:
            connection.execute(
                "ALTER TABLE links ADD COLUMN target_block_id INTEGER "
                "REFERENCES blocks(id) ON DELETE SET NULL"
            )
        if "anchor_kind" not in columns:
            connection.execute("ALTER TABLE links ADD COLUMN anchor_kind TEXT")
        if "anchor_resolved" not in columns:
            connection.execute(
                "ALTER TABLE links ADD COLUMN anchor_resolved INTEGER NOT NULL DEFAULT 0"
            )
        connection.execute(
            "CREATE INDEX IF NOT EXISTS idx_links_anchor "
            "ON links(anchor_resolved, anchor_norm)"
        )
        # Force a document + anchor resolution pass after migration.
        connection.execute(
            "UPDATE links SET resolved = 0, anchor_resolved = 0 "
            "WHERE anchor_raw IS NOT NULL"
        )

    if version < 3:
        columns = _column_names(connection, "documents")
        if "parse_warnings" not in columns:
            connection.execute(
                "ALTER TABLE documents ADD COLUMN parse_warnings TEXT NOT NULL DEFAULT '[]'"
            )
        # Reparse every document so warnings are populated.
        connection.execute("UPDATE documents SET parse_version = 0")

    connection.execute(
        "INSERT INTO meta(key, value) VALUES ('schema_version', ?) "
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (str(SCHEMA_VERSION),),
    )
    connection.commit()
    logger.info("migrated index schema from version %s to %s", version, SCHEMA_VERSION)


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
    for table in ("docs_fts", "blocks", "links", "doc_tags", "headings", "tags", "documents"):
        connection.execute(f"DELETE FROM {table}")
    connection.commit()
