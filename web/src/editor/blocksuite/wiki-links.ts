import { mapOutsideCode } from './markdown-utils'

const WIKI_RE = /(!?)\[\[([^[\]\n]+?)\]\]/g
const WIKI_LINK_RE = /\[([^\]]*)\]\(wiki:([^)]+)\)/g

export interface WikiLinkParts {
  inner: string
  target: string
  anchor: string
  alias: string | null
}

/**
 * Decode a `wiki:` href back into note target, anchor, and optional alias.
 */
export function parseWikiHref(href: string): WikiLinkParts | null {
  if (!href.startsWith('wiki:')) return null

  let inner: string
  try {
    inner = decodeURIComponent(href.slice('wiki:'.length))
  } catch {
    inner = href.slice('wiki:'.length)
  }
  if (!inner.trim()) return null

  const [beforeAlias, aliasPart] = inner.split('|', 2)
  const alias = aliasPart?.trim() || null
  const hash = beforeAlias.indexOf('#')
  const target = (hash >= 0 ? beforeAlias.slice(0, hash) : beforeAlias).trim()
  const anchor = hash >= 0 ? beforeAlias.slice(hash + 1).trim() : ''

  return { inner, target, anchor, alias }
}

/**
 * Convert `[[target#anchor|alias]]` into a normal Markdown link with a
 * `wiki:` scheme so BlockSuite can render/edit it as an inline link.
 * Embeds (`![[...]]`) are left untouched for now.
 */
export function encodeWikiLinks(markdown: string): string {
  return mapOutsideCode(markdown, (text) =>
    text.replace(WIKI_RE, (match, bang: string, inner: string) => {
      if (bang === '!') return match

      const [targetPart, alias] = inner.split('|', 2)
      const target = targetPart.trim()
      if (!target) return match

      const label = (alias ?? target).trim()
      return `[${label}](wiki:${encodeURIComponent(inner)})`
    }),
  )
}

/**
 * Restore `wiki:` links produced by BlockSuite to the original wiki syntax.
 */
export function decodeWikiLinks(markdown: string): string {
  return mapOutsideCode(markdown, (text) =>
    text.replace(WIKI_LINK_RE, (_match, label: string, encoded: string) => {
      let inner: string
      try {
        inner = decodeURIComponent(encoded)
      } catch {
        inner = encoded
      }

      const [targetPart, alias] = inner.split('|', 2)
      const target = targetPart.trim()
      const finalLabel = label.trim()

      if (alias) {
        return `[[${inner}]]`
      }
      if (finalLabel === target || finalLabel === inner.trim()) {
        return `[[${inner}]]`
      }
      return `[[${inner}|${finalLabel}]]`
    }),
  )
}
