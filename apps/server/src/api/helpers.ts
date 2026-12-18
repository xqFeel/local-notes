import { ctx } from '../context'
import { ApiError } from '../errors'
import { isFlowName } from '../vault/flows'
import {
  ensureMarkdownPath,
  normalizeRelPath,
  PathError,
  resolveInRoot,
} from '../vault/paths'

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export interface VaultTarget {
  rel: string
  target: string
}

function resolveVault(rel: string): VaultTarget {
  try {
    const target = resolveInRoot(ctx().config.vault, rel)
    return { rel, target }
  } catch (error) {
    if (error instanceof PathError) {
      throw new ApiError(403, 'PATH_OUTSIDE_VAULT', error.message)
    }
    throw error
  }
}

export function vaultMarkdownTarget(rawPath: string): VaultTarget {
  let rel: string
  try {
    rel = ensureMarkdownPath(rawPath)
  } catch (error) {
    throw new ApiError(400, 'INVALID_PATH', errorMessage(error))
  }
  return resolveVault(rel)
}

export function vaultFolderTarget(rawPath: string, allowEmpty = false): VaultTarget {
  let rel: string
  try {
    rel = normalizeRelPath(rawPath, { allowEmpty })
  } catch (error) {
    throw new ApiError(400, 'INVALID_PATH', errorMessage(error))
  }
  return resolveVault(rel)
}

export function vaultFlowTarget(rawPath: string): VaultTarget {
  let rel: string
  try {
    rel = normalizeRelPath(rawPath)
  } catch (error) {
    throw new ApiError(400, 'INVALID_PATH', errorMessage(error))
  }
  if (!isFlowName(rel)) {
    throw new ApiError(400, 'INVALID_PATH', `not a flow file: ${JSON.stringify(rawPath)}`)
  }
  return resolveVault(rel)
}

export function intParam(
  value: unknown,
  fallback: number,
  options: { min?: number; max?: number; name?: string } = {},
): number {
  if (value === undefined || value === null || value === '') return fallback
  const parsed = typeof value === 'number' ? value : Number.parseInt(String(value), 10)
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed)) {
    throw new ApiError(400, 'BAD_REQUEST', `invalid ${options.name ?? 'integer'} parameter`)
  }
  if (options.min !== undefined && parsed < options.min) {
    throw new ApiError(400, 'BAD_REQUEST', `${options.name ?? 'value'} is below minimum`)
  }
  if (options.max !== undefined && parsed > options.max) {
    throw new ApiError(400, 'BAD_REQUEST', `${options.name ?? 'value'} is above maximum`)
  }
  return parsed
}

export function stringParam(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new ApiError(400, 'BAD_REQUEST', `${name} is required`)
  }
  return value
}

export function bodyRecord(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(400, 'BAD_REQUEST', 'request body must be an object')
  }
  return body as Record<string, unknown>
}

export function optionalBody(body: unknown): Record<string, unknown> {
  if (body === undefined || body === null) return {}
  return bodyRecord(body)
}
