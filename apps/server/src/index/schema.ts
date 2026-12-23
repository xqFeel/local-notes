import { all, get, run, type Db, type SqlParam } from './db'

export const SCHEMA_VERSION = 5

const DDL = `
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
CREATE INDEX IF NOT EXISTS idx_documents_path_nocase ON documents(path COLLATE NOCASE);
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
CREATE INDEX IF NOT EXISTS idx_links_resolved_source ON links(resolved, source_doc_id);
CREATE INDEX IF NOT EXISTS idx_links_resolved_target ON links(resolved, target_doc_id);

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
`

const TABLES = ['docs_fts', 'links', 'doc_tags', 'tags', 'documents']

function createFts(db: Db): void {
  try {
    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(
        title,
        body,
        tokenize = 'trigram'
      )
    `)
  } catch {
    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS docs_fts USING fts5(
        title,
        body,
        tokenize = 'unicode61'
      )
    `)
  }
}

function currentVersion(db: Db): number | null {
  const exists = get(db, "SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'meta'")
  if (!exists) return null
  const row = get<{ value: string }>(db, "SELECT value FROM meta WHERE key = 'schema_version'")
  return row ? Number.parseInt(row.value, 10) : null
}

function resetSchema(db: Db): void {
  db.exec('PRAGMA foreign_keys = OFF')
  for (const table of [...TABLES, 'blocks', 'headings', 'meta']) {
    db.exec(`DROP TABLE IF EXISTS ${table}`)
  }
  db.exec('PRAGMA foreign_keys = ON')
}

export function ensureSchema(db: Db): void {
  const version = currentVersion(db)
  if (version !== null && version > SCHEMA_VERSION) {
    throw new Error(`index schema version ${version} is newer than ${SCHEMA_VERSION}`)
  }
  if (version === SCHEMA_VERSION) {
    const fts = get(
      db,
      "SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'docs_fts'",
    )
    if (fts) return
  }
  if (version !== null && version < SCHEMA_VERSION) resetSchema(db)
  db.exec(DDL)
  createFts(db)
  run(
    db,
    "INSERT INTO meta(key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    [String(SCHEMA_VERSION)],
  )
}

export function setMeta(db: Db, key: string, value: string): void {
  run(
    db,
    'INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, value],
  )
}

export function getMeta(db: Db, key: string): string | null {
  const row = get<{ value: string }>(db, 'SELECT value FROM meta WHERE key = ?', [key])
  return row ? row.value : null
}

export function clearAll(db: Db): void {
  for (const table of TABLES) db.exec(`DELETE FROM ${table}`)
}

export function queryAll<T>(db: Db, sql: string, params: SqlParam[] = []): T[] {
  return all<T>(db, sql, params)
}
