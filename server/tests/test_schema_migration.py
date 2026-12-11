from __future__ import annotations

import sqlite3

from app.index.schema import SCHEMA_VERSION, ensure_schema, get_meta


def test_old_schema_is_rebuilt(tmp_path) -> None:
    connection = sqlite3.connect(tmp_path / "notes.db")
    connection.row_factory = sqlite3.Row
    connection.executescript(
        """
        CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
        INSERT INTO meta(key, value) VALUES ('schema_version', '3');

        CREATE TABLE links (
          id            INTEGER PRIMARY KEY,
          source_doc_id INTEGER NOT NULL,
          target_doc_id INTEGER,
          target_raw    TEXT NOT NULL,
          target_norm   TEXT NOT NULL,
          anchor_raw    TEXT,
          anchor_norm   TEXT,
          kind          TEXT NOT NULL,
          embed         INTEGER NOT NULL DEFAULT 0,
          resolved      INTEGER NOT NULL DEFAULT 0,
          candidates    TEXT,
          line          INTEGER
        );

        CREATE TABLE headings (
          id INTEGER PRIMARY KEY,
          doc_id INTEGER NOT NULL,
          level INTEGER NOT NULL,
          text TEXT NOT NULL,
          anchor_norm TEXT NOT NULL,
          line INTEGER NOT NULL
        );

        CREATE TABLE blocks (
          id INTEGER PRIMARY KEY,
          doc_id INTEGER NOT NULL,
          block_key TEXT NOT NULL,
          kind TEXT NOT NULL,
          text TEXT,
          line_start INTEGER NOT NULL,
          line_end INTEGER NOT NULL
        );
        """
    )
    connection.commit()

    ensure_schema(connection)

    link_columns = {row["name"] for row in connection.execute("PRAGMA table_info(links)")}
    assert link_columns == {
        "id",
        "source_doc_id",
        "target_doc_id",
        "target_raw",
        "target_norm",
        "kind",
        "resolved",
        "candidates",
        "line",
    }
    document_columns = {
        row["name"] for row in connection.execute("PRAGMA table_info(documents)")
    }
    assert "note_id" in document_columns
    assert get_meta(connection, "schema_version") == str(SCHEMA_VERSION)

    tables = {
        row["name"]
        for row in connection.execute("SELECT name FROM sqlite_master WHERE type = 'table'")
    }
    assert "headings" not in tables
    assert "blocks" not in tables
    connection.close()
