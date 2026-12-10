from __future__ import annotations

import sqlite3

from app.index.schema import SCHEMA_VERSION, ensure_schema, get_meta


def test_migrates_v1_links_table(tmp_path) -> None:
    connection = sqlite3.connect(tmp_path / "notes.db")
    connection.row_factory = sqlite3.Row
    connection.executescript(
        """
        CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
        INSERT INTO meta(key, value) VALUES ('schema_version', '1');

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
          line          INTEGER,
          UNIQUE (source_doc_id, target_norm, anchor_norm, kind, line)
        );

        INSERT INTO links(
          source_doc_id, target_raw, target_norm, anchor_raw, anchor_norm,
          kind, resolved, line
        ) VALUES (1, 'note', 'note', '^blk-001', '^blk-001', 'wiki', 1, 1);
        """
    )
    connection.commit()

    ensure_schema(connection)

    columns = {row["name"] for row in connection.execute("PRAGMA table_info(links)")}
    assert {"target_block_id", "anchor_kind", "anchor_resolved"} <= columns
    document_columns = {
        row["name"] for row in connection.execute("PRAGMA table_info(documents)")
    }
    assert "parse_warnings" in document_columns
    assert get_meta(connection, "schema_version") == str(SCHEMA_VERSION)

    row = connection.execute("SELECT resolved, anchor_resolved FROM links").fetchone()
    assert int(row["resolved"]) == 0
    assert int(row["anchor_resolved"]) == 0
    connection.close()
