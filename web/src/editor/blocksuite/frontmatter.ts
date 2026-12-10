export interface SplitFrontmatter {
  raw: string
  body: string
  title: string | null
  leadingNewlines: number
}

const FRONTMATTER_RE = /^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)(?:\r?\n|$)/

export function splitFrontmatter(markdown: string): SplitFrontmatter {
  const match = FRONTMATTER_RE.exec(markdown)
  if (!match) {
    return { raw: '', body: markdown, title: null, leadingNewlines: 0 }
  }

  const raw = match[0]
  const body = markdown.slice(raw.length)
  const titleMatch = /^title:\s*["']?(.+?)["']?\s*$/m.exec(raw)
  return {
    raw,
    body,
    title: titleMatch ? titleMatch[1].trim() : null,
    leadingNewlines: (body.match(/^\n*/)?.[0].length ?? 0),
  }
}

export function joinFrontmatter(raw: string, body: string): string {
  return raw ? raw + body : body
}
