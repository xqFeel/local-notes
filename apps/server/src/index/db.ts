import { mkdirSync, existsSync, rmSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export type Db = DatabaseSync
export type SqlParam = string | number | bigint | null | Uint8Array

export function connect(dbPath: string): Db {
  mkdirSync(dirname(dbPath), { recursive: true })
  const db = new DatabaseSync(dbPath)
  db.exec('PRAGMA journal_mode = WAL')
  db.exec('PRAGMA synchronous = NORMAL')
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('PRAGMA busy_timeout = 5000')
  db.exec('PRAGMA cache_size = -64000')
  db.exec('PRAGMA temp_store = MEMORY')
  return db
}

function normalizeRow<T>(row: unknown): T {
  if (!row || typeof row !== 'object') return row as T
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(row as Record<string, unknown>)) {
    result[key] = typeof value === 'bigint' ? Number(value) : value
  }
  return result as T
}

export function all<T = Record<string, unknown>>(
  db: Db,
  sql: string,
  params: SqlParam[] = [],
): T[] {
  const statement = db.prepare(sql)
  statement.setReadBigInts(true)
  const rows = statement.all(...params) as unknown[]
  return rows.map((row) => normalizeRow<T>(row))
}

export function get<T = Record<string, unknown>>(
  db: Db,
  sql: string,
  params: SqlParam[] = [],
): T | undefined {
  const statement = db.prepare(sql)
  statement.setReadBigInts(true)
  const row = statement.get(...params)
  return row === undefined ? undefined : normalizeRow<T>(row)
}

export function run(
  db: Db,
  sql: string,
  params: SqlParam[] = [],
): { changes: number; lastInsertRowid: number } {
  const result = db.prepare(sql).run(...params)
  return {
    changes: Number(result.changes),
    lastInsertRowid: Number(result.lastInsertRowid),
  }
}

export function removeDbFiles(path: string, includeMain = true): void {
  const suffixes = includeMain ? ['', '-wal', '-shm'] : ['-wal', '-shm']
  for (const suffix of suffixes) {
    const candidate = path + suffix
    if (existsSync(candidate)) {
      try {
        rmSync(candidate, { force: true })
      } catch {
        // Ignore cleanup failures.
      }
    }
  }
}
