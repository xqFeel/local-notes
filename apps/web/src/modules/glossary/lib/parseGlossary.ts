export interface GlossaryTerm {
  key: string
  term: string
  tags: string[]
  description: string
  branches: string[]
  example: string
  type: string
  sourcePath: string
  line: number
}

export interface GlossaryTypeGroup {
  type: string
  terms: GlossaryTerm[]
}

export interface GlossaryFile {
  path: string
  name: string
  groups: GlossaryTypeGroup[]
}

const FIELD_RE = /^\s*\*\*\s*(术语|标签|说明|示例|分支说明)\s*\*\*\s*[:：]\s*(.*)$/
const EXAMPLE_LINE_RE = /^\s*示例\s*[:：]\s*(.*)$/
const FENCE_RE = /^\s*(```|~~~)/
const H1_RE = /^#\s+(.+?)\s*#*\s*$/
const H2_RE = /^##\s+(.+?)\s*#*\s*$/

type Field = 'term' | 'tags' | 'description' | 'branch' | 'example'

interface Draft {
  line: number
  term: string
  tags: string
  description: string[]
  branches: string[]
  example: string[]
}

function frontmatterEnd(lines: string[]): number {
  if (lines[0]?.trim() !== '---') return 0
  for (let index = 1; index < lines.length; index += 1) {
    const value = lines[index].trim()
    if (value === '---' || value === '...') return index + 1
  }
  return 0
}

function parseTags(raw: string): string[] {
  const seen = new Set<string>()
  const tags: string[] = []
  for (const part of raw.split(/[,，]/)) {
    const value = part.trim()
    if (!value) continue
    const key = value.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    tags.push(value)
  }
  return tags
}

/**
 * Parse one glossary Markdown file.
 *
 * Format: `#` type, `##` term id, then `**术语** / **标签** / **说明** /
 * **分支说明** fields. `**分支说明**` may repeat for multiple branches. The
 * description keeps Markdown and fenced code blocks. Lines that are not
 * fields (for example pasted images) are ignored.
 */
export function parseGlossaryMarkdown(markdown: string, path: string): GlossaryFile {
  const lines = markdown.split(/\r?\n/)
  const stem = (path.split('/').pop() ?? path).replace(/\.(md|markdown)$/i, '')
  const groups = new Map<string, GlossaryTerm[]>()
  let currentType = ''
  let draft: Draft | null = null
  let field: Field | null = null
  let inFence = false

  const flush = () => {
    if (!draft) return
    const value = draft.term.trim()
    if (!value) {
      draft = null
      return
    }
    const type = currentType || stem
    const description = draft.description.join('\n').trim()
    const branches = draft.branches
      .map((branch) => branch.trim())
      .filter((branch) => branch.length > 0)
    const example = draft.example.join('\n').trim()
    const term: GlossaryTerm = {
      key: `${path}#L${draft.line}`,
      term: value,
      tags: parseTags(draft.tags),
      description,
      branches,
      example,
      type,
      sourcePath: path,
      line: draft.line,
    }
    const list = groups.get(type) ?? []
    list.push(term)
    groups.set(type, list)
    draft = null
  }

  for (let index = frontmatterEnd(lines); index < lines.length; index += 1) {
    const line = lines[index]

    if (inFence) {
      if (draft && field === 'description') draft.description.push(line)
      if (draft && field === 'branch' && draft.branches.length) {
        draft.branches[draft.branches.length - 1] += `\n${line}`
      }
      if (draft && field === 'example') draft.example.push(line)
      if (FENCE_RE.test(line)) inFence = false
      continue
    }

    if (FENCE_RE.test(line)) {
      inFence = true
      if (draft && field === 'description') draft.description.push(line)
      if (draft && field === 'branch' && draft.branches.length) {
        draft.branches[draft.branches.length - 1] += `\n${line}`
      }
      if (draft && field === 'example') draft.example.push(line)
      continue
    }

    const h1 = H1_RE.exec(line)
    if (h1) {
      flush()
      currentType = h1[1].trim()
      field = null
      continue
    }

    const h2 = H2_RE.exec(line)
    if (h2) {
      flush()
      draft = { line: index + 1, term: '', tags: '', description: [], branches: [], example: [] }
      field = null
      continue
    }

    const match = FIELD_RE.exec(line)
    if (match) {
      if (!draft) continue
      const name = match[1]
      const value = match[2]
      if (name === '术语') {
        field = 'term'
        draft.term = value
      } else if (name === '标签') {
        field = 'tags'
        draft.tags = value
      } else if (name === '示例') {
        field = 'example'
        draft.example = value ? [value] : []
      } else if (name === '分支说明') {
        field = 'branch'
        draft.branches.push(value)
      } else {
        field = 'description'
        draft.description = value ? [value] : []
      }
      continue
    }

    if (draft && field === 'description') {
      const exampleMatch = EXAMPLE_LINE_RE.exec(line)
      if (exampleMatch) {
        field = 'example'
        draft.example = exampleMatch[1] ? [exampleMatch[1]] : []
        continue
      }
      draft.description.push(line)
    } else if (draft && field === 'branch') {
      if (!draft.branches.length) draft.branches.push('')
      draft.branches[draft.branches.length - 1] += `\n${line}`
    } else if (draft && field === 'example') {
      draft.example.push(line)
    }
  }

  flush()

  return {
    path,
    name: path.split('/').pop() ?? path,
    groups: [...groups.entries()].map(([type, terms]) => ({ type, terms })),
  }
}
