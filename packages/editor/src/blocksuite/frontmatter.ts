export interface SplitFrontmatter {
  raw: string
  body: string
  title: string | null
  noteId: string | null
  leadingNewlines: number
}

const FRONTMATTER_RE = /^---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)(?:\r?\n|$)/

export function splitFrontmatter(markdown: string): SplitFrontmatter {
  const match = FRONTMATTER_RE.exec(markdown)
  if (!match) {
    return { raw: '', body: markdown, title: null, noteId: null, leadingNewlines: 0 }
  }

  const raw = match[0]
  const body = markdown.slice(raw.length)
  const titleMatch = /^title:\s*["']?(.+?)["']?\s*$/m.exec(raw)
  const noteIdMatch = /^note_id:\s*["']?([A-Za-z0-9_-]{8,64})["']?\s*$/m.exec(raw)
  return {
    raw,
    body,
    title: titleMatch ? titleMatch[1].trim() : null,
    noteId: noteIdMatch ? noteIdMatch[1] : null,
    leadingNewlines: (body.match(/^\n*/)?.[0].length ?? 0),
  }
}

export function joinFrontmatter(raw: string, body: string): string {
  return raw ? raw + body : body
}

/**
 * Set `title` in the YAML frontmatter without touching the rest of the block.
 * Adds a frontmatter block when the document has none.
 */
export function setFrontmatterTitle(markdown: string, title: string): string {
  const value = JSON.stringify(title.replace(/\r?\n/g, ' ').trim())
  const match = /^---\r?\n([\s\S]*?)\r?\n(---|\.\.\.)(\r?\n|$)/.exec(markdown)
  if (!match) {
    return `---\ntitle: ${value}\n---\n${markdown}`
  }

  const lines = match[1].split(/\r?\n/)
  let found = false
  const next = lines.map((line) => {
    if (/^title\s*:/.test(line)) {
      found = true
      return `title: ${value}`
    }
    return line
  })
  if (!found) next.unshift(`title: ${value}`)

  const rest = markdown.slice(match[0].length)
  return `---\n${next.join('\n')}\n${match[2]}${match[3]}${rest}`
}
