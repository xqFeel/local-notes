export const FLOW_SUFFIX = '.flow.json'

function pathToUrl(prefix: string, path: string): string {
  return `/${prefix}/${path
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeURIComponent(segment))
    .join('/')}`
}

/** Build the `/doc/...` route for a vault-relative Markdown path. */
export function docPathToUrl(path: string): string {
  return pathToUrl('doc', path)
}

/** Build the `/flow/...` route for a vault-relative Flow path. */
export function flowPathToUrl(path: string): string {
  return pathToUrl('flow', path)
}

export function isFlowFileName(name: string): boolean {
  return name.toLowerCase().endsWith(FLOW_SUFFIX)
}

export function flowDisplayName(name: string): string {
  return isFlowFileName(name) ? name.slice(0, -FLOW_SUFFIX.length) : name
}

/** Display name for tree labels and rename inputs: hide Markdown / Flow suffixes. */
export function docDisplayName(name: string): string {
  if (isFlowFileName(name)) return name.slice(0, -FLOW_SUFFIX.length)
  return name.replace(/\.(md|markdown)$/i, '')
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment)
  } catch {
    return segment
  }
}

/** Normalize a router splat param into a vault-relative path. */
export function routePathFromParam(value: string | string[] | undefined): string {
  const raw = Array.isArray(value) ? value.join('/') : (value ?? '')
  return raw
    .split('/')
    .filter((segment) => segment.length > 0)
    .map(decodeSegment)
    .join('/')
}
