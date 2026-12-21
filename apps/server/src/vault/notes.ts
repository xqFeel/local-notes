import { randomUUID } from 'node:crypto'

export const NOTE_ID_RE = /^[A-Za-z0-9_-]{8,64}$/

/** Insert a fresh note_id into frontmatter when missing (Vault create semantics). */
export function withNoteId(content: string): string {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n(---|\.\.\.)(\r?\n|$)/)
  if (!match) {
    return `---\nnote_id: ${randomUUID()}\n---\n${content}`
  }
  const lines = match[1].split(/\r?\n/)
  for (const line of lines) {
    const colon = line.indexOf(':')
    const key = colon >= 0 ? line.slice(0, colon).trim() : line.trim()
    const rawValue = colon >= 0 ? line.slice(colon + 1).trim() : ''
    const value = rawValue.replace(/^["']|["']$/g, '')
    if (key === 'note_id' && NOTE_ID_RE.test(value)) return content
  }
  const noteId = randomUUID()
  const body = [noteId ? `note_id: ${noteId}` : '', ...lines].join('\n')
  return `---\n${body}\n${match[2]}${match[3]}${content.slice(match[0].length)}`
}
