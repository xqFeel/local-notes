/** Build the `/doc/...` route for a vault-relative Markdown path. */
export function docPathToUrl(path: string): string {
  return `/doc/${path
    .split('/')
    .filter((segment) => segment.length > 0)
    .map((segment) => encodeURIComponent(segment))
    .join('/')}`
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
