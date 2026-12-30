import {
  constants as fsConstants,
  copyFileSync,
  existsSync,
  mkdirSync,
  statSync,
  unlinkSync,
} from 'node:fs'
import { rename as renameAsync } from 'node:fs/promises'
import { dirname } from 'node:path'

const RETRY_DELAYS_MS = [0, 60, 120, 250, 500, 900, 1500]

function isTransientMoveError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code
  return code === 'EPERM' || code === 'EBUSY' || code === 'EACCES'
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Move a file or directory within the vault.
 *
 * Windows can briefly reject `rename` with EPERM/EBUSY while an antivirus,
 * indexer or another process still holds the file. Retry transient failures
 * with backoff; for a single file fall back to copy + unlink when possible.
 */
export async function movePath(source: string, target: string): Promise<void> {
  mkdirSync(dirname(target), { recursive: true })
  let lastError: unknown
  for (let attempt = 0; attempt < RETRY_DELAYS_MS.length; attempt += 1) {
    const delay = RETRY_DELAYS_MS[attempt]
    if (delay > 0) await sleep(delay)
    try {
      await renameAsync(source, target)
      return
    } catch (error) {
      lastError = error
      if (!isTransientMoveError(error)) throw error
    }
  }

  let isFile = false
  try {
    isFile = statSync(source).isFile()
  } catch {
    isFile = false
  }
  if (isFile) {
    try {
      copyFileSync(source, target, fsConstants.COPYFILE_EXCL)
    } catch (error) {
      throw error ?? lastError
    }
    try {
      unlinkSync(source)
      return
    } catch (error) {
      try {
        if (existsSync(target)) unlinkSync(target)
      } catch {
        // Best-effort cleanup of the fallback copy.
      }
      lastError = error
    }
  }
  throw lastError ?? new Error(`failed to move ${source} to ${target}`)
}

export function moveErrorMessage(error: unknown): string {
  const code = (error as NodeJS.ErrnoException | undefined)?.code
  const message = error instanceof Error ? error.message : String(error)
  if (code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') {
    return `${message}（目标文件可能正被其他程序占用或没有权限，请关闭占用程序后重试）`
  }
  return message
}
