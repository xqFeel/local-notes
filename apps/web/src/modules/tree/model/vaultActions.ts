import { api } from '@local-notes/shared'

function filenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback
  const encoded = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header)
  if (encoded) {
    try {
      return decodeURIComponent(encoded[1].trim())
    } catch {
      // Fall through to the plain filename.
    }
  }
  const plain = /filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;]+)/i.exec(header)
  return (plain?.[1] ?? plain?.[2] ?? fallback).trim() || fallback
}

/** Copy the OS absolute path of a vault file or folder. */
export async function copyVaultPath(path: string): Promise<string> {
  const result = await api.get<{ path: string }>(
    `/system/path?path=${encodeURIComponent(path)}`,
  )
  if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
  await navigator.clipboard.writeText(result.path)
  return result.path
}

/** Download a vault file/folder export (markdown, flow, or a zip archive). */
export async function downloadVaultExport(path: string): Promise<void> {
  const response = await fetch(`/api/export?path=${encodeURIComponent(path)}`)
  if (!response.ok) {
    let message = `导出失败（HTTP ${response.status}）`
    try {
      const body = (await response.json()) as { error?: { message?: string } }
      if (body.error?.message) message = body.error.message
    } catch {
      // Keep the status message for non-JSON errors.
    }
    throw new Error(message)
  }
  const blob = await response.blob()
  const fallback = path.split('/').pop() ?? 'export'
  const filename = filenameFromDisposition(
    response.headers.get('Content-Disposition'),
    fallback,
  )
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.style.display = 'none'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
