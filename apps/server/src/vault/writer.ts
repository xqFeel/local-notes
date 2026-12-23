import { createHash, randomBytes } from 'node:crypto'
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeSync,
} from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import { isInside } from './paths'
import { invalidateTreeCache } from './treeCache'

export const ALLOWED_IMAGE_SUFFIXES = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.svg',
])

export const SELF_WRITE_TTL_MS = 15_000
const selfWrites = new Map<string, { hash: string; stamp: number }>()

export function sha256Bytes(data: Buffer | Uint8Array): string {
  return 'sha256:' + createHash('sha256').update(data).digest('hex')
}

export function sha256Text(text: string): string {
  return sha256Bytes(Buffer.from(text, 'utf8'))
}

export function decodeUtf8Strict(data: Buffer): string {
  return new TextDecoder('utf-8', { fatal: true }).decode(data)
}

export function readText(path: string): { text: string; raw: Buffer } {
  const raw = readFileSync(path)
  return { text: decodeUtf8Strict(raw), raw }
}

export function atomicWriteBytes(path: string, data: Buffer): void {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = join(
    dirname(path),
    `.${path.split(/[\\/]/).pop()}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`,
  )
  let fd: number | null = null
  try {
    fd = openSync(tmp, 'w')
    writeSync(fd, data)
    fsyncSync(fd)
    closeSync(fd)
    fd = null
    renameSync(tmp, path)
    invalidateTreeCache()
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd)
      } catch {
        // Ignore close failure.
      }
    }
    if (existsSync(tmp)) {
      try {
        unlinkSync(tmp)
      } catch {
        // Ignore cleanup failure.
      }
    }
  }
}

export function atomicWriteText(path: string, text: string): void {
  atomicWriteBytes(path, Buffer.from(text, 'utf8'))
}

export function rememberSelfWrite(relPath: string, hash: string): void {
  const now = Date.now()
  for (const [key, value] of selfWrites) {
    if (now - value.stamp > SELF_WRITE_TTL_MS) selfWrites.delete(key)
  }
  selfWrites.set(relPath, { hash, stamp: now })
}

export function isSelfWrite(relPath: string, path: string): boolean {
  const entry = selfWrites.get(relPath)
  if (!entry) return false
  if (Date.now() - entry.stamp > SELF_WRITE_TTL_MS) {
    selfWrites.delete(relPath)
    return false
  }
  try {
    return sha256Bytes(readFileSync(path)) === entry.hash
  } catch {
    return false
  }
}

const MIME_EXTENSIONS: Record<string, string> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/svg+xml': '.svg',
}

export function assetSuffix(
  uploadName: string | null | undefined,
  contentType: string | null | undefined,
): string {
  const suffix = extname(uploadName || '').toLowerCase()
  if (ALLOWED_IMAGE_SUFFIXES.has(suffix)) return suffix
  const guessed = MIME_EXTENSIONS[(contentType || '').split(';')[0].trim().toLowerCase()]
  if (guessed && ALLOWED_IMAGE_SUFFIXES.has(guessed)) return guessed
  throw new Error(`unsupported image type: ${uploadName || contentType || 'unknown'}`)
}

function timestamp(): string {
  const d = new Date()
  const p = (n: number, width = 2) => String(n).padStart(width, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(
    d.getMinutes(),
  )}${p(d.getSeconds())}`
}

export function saveAsset(
  notePath: string,
  uploadName: string | null | undefined,
  contentType: string | null | undefined,
  data: Buffer,
  root?: string,
): string {
  const suffix = assetSuffix(uploadName, contentType)
  const noteDir = dirname(notePath)
  let rootReal: string | null = null
  if (root) {
    try {
      rootReal = realpathSync(root)
    } catch {
      rootReal = resolve(root)
    }
    let noteDirReal = noteDir
    try {
      noteDirReal = realpathSync(noteDir)
    } catch {
      // Fall back to the lexical path for error reporting below.
    }
    if (!isInside(rootReal, noteDirReal)) {
      throw new Error('asset directory escapes root')
    }
  }
  const assetsDir = join(noteDir, 'assets')
  if (rootReal) {
    if (existsSync(assetsDir)) {
      let assetsReal: string
      try {
        assetsReal = realpathSync(assetsDir)
      } catch {
        throw new Error('asset directory is not accessible')
      }
      if (!isInside(rootReal, assetsReal)) {
        throw new Error('asset directory escapes root')
      }
    }
  }
  mkdirSync(assetsDir, { recursive: true })
  if (rootReal) {
    let assetsReal: string
    try {
      assetsReal = realpathSync(assetsDir)
    } catch {
      throw new Error('asset directory is not accessible')
    }
    if (!isInside(rootReal, assetsReal)) {
      throw new Error('asset directory escapes root')
    }
  }
  const stamp = timestamp()
  for (let i = 0; i < 10; i += 1) {
    const candidate = join(assetsDir, `image-${stamp}-${randomBytes(2).toString('hex')}${suffix}`)
    if (!existsSync(candidate)) {
      atomicWriteBytes(candidate, data)
      return candidate
    }
  }
  throw new Error('could not allocate an asset file name')
}

export function statMtimeNs(path: string): number {
  const stat = statSync(path, { bigint: true })
  return Number(stat.mtimeNs)
}

export function statMtimeBigInt(path: string): bigint {
  return statSync(path, { bigint: true }).mtimeNs
}
