import MarkdownIt from 'markdown-it'
import type Token from 'markdown-it/lib/token.mjs'
import { posix } from 'node:path'
import { parse as parseYaml } from 'yaml'

const md = new MarkdownIt('commonmark', { html: false })

export const PARSE_VERSION = 3
export const NOTE_ID_RE = /^[A-Za-z0-9_-]{8,64}$/
const TAG_RE = /(?<![\p{L}\p{N}_/#])#([\p{L}\p{N}_/-]+)/gu
const REMOTE_PREFIXES = ['#', 'http://', 'https://', 'mailto:', '//', 'data:']

export interface ParsedLink {
  target_raw: string
  target_norm: string
  kind: 'markdown'
  line: number
}

export interface ParseWarning {
  code: string
  message: string
  line: number
}

export interface ParsedMarkdown {
  path: string
  stem: string
  note_id: string | null
  title: string
  frontmatter_title: string | null
  frontmatter: Record<string, unknown>
  links: ParsedLink[]
  tags: string[]
  warnings: ParseWarning[]
  body_text: string
}

export function normalizeSpace(text: string): string {
  return text.trim().split(/\s+/).filter(Boolean).join(' ')
}

export function casefold(text: string): string {
  return text.normalize('NFC').toLowerCase()
}

export function normalizeTarget(raw: string): string {
  let text = raw.trim().normalize('NFC').replace(/\\/g, '/')
  const lower = text.toLowerCase()
  if (lower.endsWith('.markdown')) text = text.slice(0, -'.markdown'.length)
  else if (lower.endsWith('.md')) text = text.slice(0, -'.md'.length)
  while (text.startsWith('./')) text = text.slice(2)
  return text
}

function splitLinesKeepEnds(text: string): string[] {
  const lines: string[] = []
  const re = /[^\n]*\n|[^\n]+$/g
  let match: RegExpExecArray | null
  while ((match = re.exec(text)) !== null) {
    lines.push(match[0])
    if (match[0].length === 0) break
  }
  return lines
}

/** Return (metadata, body, line_offset). Non-closed frontmatter is body. */
export function splitFrontmatter(text: string): {
  metadata: Record<string, unknown>
  content: string
  lineOffset: number
} {
  const lines = splitLinesKeepEnds(text)
  if (lines.length === 0 || lines[0].trim() !== '---') {
    return { metadata: {}, content: text, lineOffset: 0 }
  }
  for (let i = 1; i < lines.length; i += 1) {
    const marker = lines[i].trim()
    if (marker === '---' || marker === '...') {
      const raw = lines.slice(1, i).join('')
      let metadata: Record<string, unknown> = {}
      try {
        const parsed = parseYaml(raw)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          metadata = parsed as Record<string, unknown>
        }
      } catch {
        metadata = {}
      }
      return { metadata, content: lines.slice(i + 1).join(''), lineOffset: i + 1 }
    }
  }
  return { metadata: {}, content: text, lineOffset: 0 }
}

export function noteIdFromMetadata(
  metadata: Record<string, unknown>,
): { noteId: string | null; error: string | null } {
  const raw = metadata.note_id
  if (raw === undefined || raw === null) return { noteId: null, error: null }
  const value = String(raw).trim()
  if (!value) return { noteId: null, error: null }
  if (!NOTE_ID_RE.test(value)) {
    return {
      noteId: null,
      error: 'note_id 必须是 8-64 位字母、数字、下划线或连字符',
    }
  }
  return { noteId: value, error: null }
}

function frontmatterTags(metadata: Record<string, unknown>): string[] {
  const raw = metadata.tags
  if (raw === undefined || raw === null) return []
  let values: string[]
  if (typeof raw === 'string') values = raw.split(',')
  else if (Array.isArray(raw)) values = raw.map((item) => String(item))
  else return []
  return values
    .map((value) => value.trim().replace(/^#+/, ''))
    .filter((value) => value.length > 0)
}

function isLocalLink(href: string): boolean {
  if (!href || REMOTE_PREFIXES.some((prefix) => href.startsWith(prefix))) return false
  const pathPart = href.split('#', 1)[0].toLowerCase()
  return pathPart.endsWith('.md') || pathPart.endsWith('.markdown')
}

function safeUnquote(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function scanInline(
  token: Token,
  line: number,
  links: ParsedLink[],
  tags: string[],
  bodyParts: string[],
): void {
  for (const child of token.children ?? []) {
    if (child.type === 'text') {
      bodyParts.push(child.content)
      TAG_RE.lastIndex = 0
      let match: RegExpExecArray | null
      while ((match = TAG_RE.exec(child.content)) !== null) {
        tags.push(match[1])
        if (match[0].length === 0) TAG_RE.lastIndex += 1
      }
    } else if (child.type === 'code_inline') {
      bodyParts.push(child.content)
    } else if (child.type === 'link_open') {
      const href = safeUnquote(child.attrGet('href') ?? '')
      if (isLocalLink(href)) {
        const targetRaw = href.split('#', 1)[0]
        links.push({
          target_raw: targetRaw,
          target_norm: casefold(normalizeTarget(targetRaw)),
          kind: 'markdown',
          line,
        })
      }
    }
  }
}

function dedupeTags(names: string[]): string[] {
  const result: string[] = []
  const seen = new Set<string>()
  for (const name of names) {
    const normalized = name.trim().replace(/^#+/, '')
    if (!normalized) continue
    const key = casefold(normalized)
    if (seen.has(key)) continue
    seen.add(key)
    result.push(normalized)
  }
  return result
}

export function parseMarkdown(text: string, path: string): ParsedMarkdown {
  const { metadata, content, lineOffset } = splitFrontmatter(text)
  const stem = posix.basename(path).replace(/\.[^.]+$/, '')
  const warnings: ParseWarning[] = []

  const links: ParsedLink[] = []
  const inlineTags: string[] = []
  const bodyParts: string[] = []
  let firstH1: string | null = null

  const tokens = md.parse(content, {})
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]
    if (token.type === 'heading_open') {
      const level =
        token.tag.startsWith('h') && /^\d+$/.test(token.tag.slice(1))
          ? Number.parseInt(token.tag.slice(1), 10)
          : 1
      const following = i + 1 < tokens.length ? tokens[i + 1] : null
      if (level === 1 && firstH1 === null && following?.type === 'inline') {
        firstH1 = normalizeSpace(following.content)
      }
    } else if (token.type === 'inline') {
      const line = (token.map ? token.map[0] : 0) + 1 + lineOffset
      scanInline(token, line, links, inlineTags, bodyParts)
    } else if (token.type === 'fence' || token.type === 'code_block') {
      bodyParts.push(token.content)
    }
  }

  const { noteId, error: noteIdError } = noteIdFromMetadata(metadata)
  if (noteIdError) {
    warnings.push({ code: 'invalid_note_id', message: noteIdError, line: 1 })
  }

  const rawTitle = metadata.title
  const frontmatterTitle =
    rawTitle !== undefined && rawTitle !== null && String(rawTitle).trim()
      ? String(rawTitle).trim()
      : null
  const title = frontmatterTitle ?? firstH1 ?? stem
  const tags = dedupeTags([...frontmatterTags(metadata), ...inlineTags])

  return {
    path,
    stem,
    note_id: noteId,
    title,
    frontmatter_title: frontmatterTitle,
    frontmatter: metadata,
    links,
    tags,
    warnings,
    body_text: normalizeSpace(bodyParts.join(' ')),
  }
}
