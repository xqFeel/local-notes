export function decodeUri(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export function normalizeLocal(value: string): string {
  return value.replace(/\\/g, '/')
}

export function isRemote(value: string): boolean {
  return /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(value) || value.startsWith('#')
}

export function resolveVaultRelative(raw: string, notePath: string): string {
  const value = normalizeLocal(decodeUri(raw)).replace(/^\.\//, '')
  if (!value) return ''
  if (value.startsWith('/')) return value.slice(1)

  const stack = notePath ? notePath.split('/').slice(0, -1) : []
  for (const part of value.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') {
      stack.pop()
      continue
    }
    stack.push(part)
  }
  return stack.join('/')
}

export function vaultRootRelative(raw: string): string {
  const value = normalizeLocal(decodeUri(raw)).replace(/^\.\//, '')
  if (value.startsWith('/')) return value.slice(1)
  if (!value || value.startsWith('../')) return ''
  return value
}

export function assetUrl(vaultPath: string): string {
  return `/api/assets?path=${encodeURIComponent(vaultPath)}`
}

export function relativeAssetPath(notePath: string, assetPath: string): string {
  const noteDir = notePath.split('/').slice(0, -1)
  const target = assetPath.split('/')
  let common = 0
  while (
    common < noteDir.length &&
    common < target.length &&
    noteDir[common] === target[common]
  ) {
    common += 1
  }
  return [...noteDir.slice(common).map(() => '..'), ...target.slice(common)].join('/')
}
