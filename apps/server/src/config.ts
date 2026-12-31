import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync, renameSync, unlinkSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'

export interface AppConfig {
  baseDir: string
  vault: string
  defaultVault: string
  appDir: string
  indexDbPath: string
  themesPath: string
  pluginsPath: string
  webDist: string
  host: string
  port: number
  logLevel: string
  corsOrigins: string[]
  maxAssetMb: number
  ignoreDirs: Set<string>
  indexOnStartup: boolean
  watchEnabled: boolean
  watchDebounceMs: number
  reconcileSeconds: number
}

function detectBaseDir(): string {
  const candidates = [resolve(__dirname, '..', '..', '..'), process.cwd()]
  for (const candidate of candidates) {
    if (
      existsSync(join(candidate, 'apps', 'web')) ||
      existsSync(join(candidate, 'web')) ||
      existsSync(join(candidate, 'pnpm-workspace.yaml'))
    ) {
      return candidate
    }
  }
  return resolve(__dirname, '..', '..', '..')
}

function loadDotEnv(baseDir: string): void {
  const envFile = join(baseDir, '.env')
  if (!existsSync(envFile)) return
  try {
    const text = readFileSync(envFile, 'utf8')
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const eq = trimmed.indexOf('=')
      if (eq <= 0) continue
      const key = trimmed.slice(0, eq).trim()
      let value = trimmed.slice(eq + 1).trim()
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1)
      }
      if (process.env[key] === undefined) process.env[key] = value
    }
  } catch {
    // Ignore malformed local env files.
  }
}

function envStr(name: string): string | undefined {
  const value = process.env[name]
  return value !== undefined && value !== '' ? value : undefined
}

function envBool(name: string, fallback: boolean): boolean {
  const value = envStr(name)
  if (value === undefined) return fallback
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase())
}

function envInt(name: string, fallback: number): number {
  const value = envStr(name)
  if (value === undefined) return fallback
  const parsed = Number.parseInt(value, 10)
  return Number.isFinite(parsed) ? parsed : fallback
}

function readStoredVaultPath(appDir: string): string | null {
  try {
    const data = JSON.parse(readFileSync(join(appDir, 'settings.json'), 'utf8')) as {
      vault_path?: unknown
    }
    if (typeof data.vault_path === 'string' && data.vault_path.trim()) {
      return data.vault_path
    }
  } catch {
    // Missing or invalid settings file: fall back to the default vault.
  }
  return null
}

export function loadConfig(): AppConfig {
  const baseDir = detectBaseDir()
  loadDotEnv(baseDir)

  const appDirRaw = envStr('NOTES_APP_DIR') ?? join(baseDir, '.notes')
  const appDir = (isAbsolute(appDirRaw) ? appDirRaw : join(baseDir, appDirRaw)).replace(
    /[\\/]+$/,
    '',
  )
  mkdirSync(appDir, { recursive: true })

  const explicitVault = envStr('NOTES_VAULT')
  const explicitDefaultVault = envStr('NOTES_DEFAULT_VAULT')
  const storedVault = explicitVault ? null : readStoredVaultPath(appDir)
  const defaultVaultRaw = explicitDefaultVault ?? join(baseDir, 'vault')
  const defaultVaultCandidate = resolve(
    isAbsolute(defaultVaultRaw) ? defaultVaultRaw : join(baseDir, defaultVaultRaw),
  )
  mkdirSync(defaultVaultCandidate, { recursive: true })
  let defaultVault = defaultVaultCandidate
  try {
    defaultVault = realpathSync(defaultVaultCandidate)
  } catch {
    defaultVault = defaultVaultCandidate
  }
  const vaultRaw = explicitVault ?? storedVault ?? defaultVaultCandidate
  const vaultCandidate = resolve(isAbsolute(vaultRaw) ? vaultRaw : join(baseDir, vaultRaw))
  mkdirSync(vaultCandidate, { recursive: true })
  let vault = vaultCandidate
  try {
    vault = realpathSync(vaultCandidate)
  } catch {
    vault = vaultCandidate
  }

  const indexDbRaw = envStr('NOTES_INDEX_DB')
  const indexDbPath = indexDbRaw
    ? resolve(isAbsolute(indexDbRaw) ? indexDbRaw : join(baseDir, indexDbRaw))
    : join(appDir, 'index', 'notes.db')

  const themesRaw = envStr('NOTES_THEMES_DIR')
  const themesPath = themesRaw
    ? resolve(isAbsolute(themesRaw) ? themesRaw : join(baseDir, themesRaw))
    : join(appDir, 'themes')

  const webDistRaw = envStr('NOTES_WEB_DIST')
  const webDist = webDistRaw
    ? resolve(isAbsolute(webDistRaw) ? webDistRaw : join(baseDir, webDistRaw))
    : join(baseDir, 'apps', 'web', 'dist')

  const pluginsPath = join(appDir, 'plugins')
  mkdirSync(dirname(indexDbPath), { recursive: true })
  mkdirSync(themesPath, { recursive: true })
  mkdirSync(pluginsPath, { recursive: true })

  const ignoreDirs = new Set(
    (envStr('NOTES_IGNORE_DIRS') ?? '.git,node_modules')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  )

  return {
    baseDir,
    vault,
    defaultVault,
    appDir,
    indexDbPath,
    themesPath,
    pluginsPath,
    webDist,
    host: envStr('NOTES_HOST') ?? '127.0.0.1',
    port: envInt('NOTES_PORT', 9777),
    logLevel: (envStr('NOTES_LOG_LEVEL') ?? 'info').toLowerCase(),
    corsOrigins: (envStr('NOTES_CORS_ORIGINS') ??
      'http://localhost:9888,http://127.0.0.1:9888')
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean),
    maxAssetMb: envInt('NOTES_MAX_ASSET_MB', 20),
    ignoreDirs,
    indexOnStartup: envBool('NOTES_INDEX_ON_STARTUP', true),
    watchEnabled: envBool('NOTES_WATCH_ENABLED', true),
    watchDebounceMs: envInt('NOTES_WATCH_DEBOUNCE_MS', 400),
    reconcileSeconds: envInt('NOTES_RECONCILE_SECONDS', 600),
  }
}

export interface Preferences {
  vault_path: string | null
  theme: string
  last_doc_path: string | null
  ui: {
    sidebar_width: number
    graph_mode: string
    custom_theme_color: string
    view_font_size: number
    ui_font_size: number
    [key: string]: unknown
  }
  editor: { autosave: boolean; autosave_debounce_ms: number; [key: string]: unknown }
  cache: { doc_max_age_ms: number; doc_max_entries: number; [key: string]: unknown }
  [key: string]: unknown
}

export function defaultPreferences(): Preferences {
  return {
    vault_path: null,
    theme: 'light-blue',
    last_doc_path: null,
    ui: {
      sidebar_width: 280,
      graph_mode: 'local',
      custom_theme_color: '#2563eb',
      view_font_size: 15,
      ui_font_size: 14,
    },
    editor: { autosave: true, autosave_debounce_ms: 1500 },
    cache: { doc_max_age_ms: 15000, doc_max_entries: 24 },
  }
}

export function preferencesPath(config: AppConfig): string {
  return join(config.appDir, 'settings.json')
}

export function loadPreferences(config: AppConfig): Preferences {
  const data = defaultPreferences()
  const path = preferencesPath(config)
  if (existsSync(path)) {
    try {
      const stored = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>
      if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
        Object.assign(data, stored)
        if (stored.ui && typeof stored.ui === 'object' && !Array.isArray(stored.ui)) {
          data.ui = { ...defaultPreferences().ui, ...(stored.ui as object) }
        }
        if (stored.editor && typeof stored.editor === 'object' && !Array.isArray(stored.editor)) {
          data.editor = { ...defaultPreferences().editor, ...(stored.editor as object) }
        }
        if (stored.cache && typeof stored.cache === 'object' && !Array.isArray(stored.cache)) {
          data.cache = { ...defaultPreferences().cache, ...(stored.cache as object) }
        }
      }
    } catch {
      // Corrupted settings are replaced with defaults in memory.
    }
  }
  if (!data.vault_path) data.vault_path = config.vault
  return data
}

export function savePreferences(config: AppConfig, data: Preferences): Preferences {
  const path = preferencesPath(config)
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.${process.pid}.tmp`
  try {
    writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8')
    try {
      renameSync(tmp, path)
    } catch {
      writeFileSync(path, JSON.stringify(data, null, 2), 'utf8')
      try {
        unlinkSync(tmp)
      } catch {
        // Best-effort temp cleanup.
      }
    }
  } catch (error) {
    try {
      unlinkSync(tmp)
    } catch {
      // Ignore cleanup errors.
    }
    throw error
  }
  return data
}
