import {
  normalizeImageAlignment,
  type ImageAlignment,
} from './image-alignment'

const FENCE_RE = /^\s*(```|~~~)/
const INDENTED_RE = /^(?: {4}|\t)/
const TABLE_DELIMITER_RE = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/
const TABLE_WIDTH_MARKER_RE =
  /^\s*<!--\s*local-notes:table-widths:\s*(.*?)\s*-->\s*$/i
const IMAGE_ALIGN_MARKER_RE =
  /^((?:[ \t]*>[ \t]?)*)\s*<!--\s*local-notes:image-align:(left|center|right)\s*-->\s*$/i
const IMAGE_MARKDOWN_RE = /!\[[^\]]*\]\([^)]*\)/g

const BLANK_PARAGRAPH_TOKEN = 'LOCALNOTESBLANKPARAGRAPH7F3A'
const EMPTY_TODO_TOKEN = 'LOCALNOTESEMPTYTODO7F5C'
const EMPTY_TODO_LINE_RE =
  /^((?:[ \t]*>[ \t]?)*[ \t]*(?:[*+-]|\d+[.)])[ \t]+\[[ xX]\])([ \t]*)(\r?)$/
const MAX_TABLE_WIDTH = 100_000

/**
 * Apply a line transform while leaving fenced code blocks and inline code
 * untouched. Wiki links / image paths must not be rewritten inside code.
 */
export function mapOutsideCode(
  markdown: string,
  transform: (text: string) => string,
): string {
  const lines = markdown.split('\n')
  let inFence = false

  return lines
    .map((line) => {
      if (FENCE_RE.test(line)) {
        inFence = !inFence
        return line
      }
      if (inFence) return line

      return line
        .split(/(`+[^`]*`+)/g)
        .map((part, index) => (index % 2 === 1 ? part : transform(part)))
        .join('')
    })
    .join('\n')
}

function isBlankLine(line: string): boolean {
  return line.trim() === ''
}

function isTokenLine(line: string): boolean {
  return line.trim() === BLANK_PARAGRAPH_TOKEN
}

function isTableDelimiterRow(line: string): boolean {
  return line.includes('|') && TABLE_DELIMITER_RE.test(line)
}

function parseWidths(raw: string): number[] | null {
  const parts = raw.split(',').map((part) => part.trim())
  if (!parts.length || parts.some((part) => !/^\d+$/.test(part))) return null
  const values = parts.map((part) => Number.parseInt(part, 10))
  if (values.some((value) => !Number.isFinite(value))) return null
  return values.map((value) => Math.min(MAX_TABLE_WIDTH, value))
}

function toggleFence(fence: string | null, line: string): string | null | undefined {
  const match = FENCE_RE.exec(line)
  if (!match) return undefined
  if (fence) return null
  return match[1] ?? '```'
}

/**
 * Convert intentional empty paragraphs into blank lines using Plan A:
 * - between blocks, one blank line is the normal separator and every extra
 *   blank line represents one empty paragraph;
 * - leading blank lines each represent an empty paragraph;
 * - trailing blank lines beyond the final newline represent empty paragraphs;
 * - blank lines inside fenced or indented code stay untouched.
 *
 * A private sentinel paragraph is inserted for each empty paragraph so the
 * Markdown adapter can import it as a real `affine:paragraph` block.
 */
export function expandBlankParagraphs(markdown: string): string {
  if (!markdown) return markdown
  const lines = markdown.split('\n')
  const out: string[] = []
  let fence: string | null = null
  let index = 0

  while (index < lines.length) {
    const line = lines[index] ?? ''
    const nextFence = toggleFence(fence, line)
    if (nextFence !== undefined) {
      fence = nextFence
      out.push(line)
      index += 1
      continue
    }
    if (fence) {
      out.push(line)
      index += 1
      continue
    }
    if (!isBlankLine(line)) {
      out.push(line)
      index += 1
      continue
    }

    let end = index + 1
    while (end < lines.length && isBlankLine(lines[end] ?? '')) end += 1
    const runLength = end - index
    const previous = index > 0 ? lines[index - 1] ?? '' : null
    const next = end < lines.length ? lines[end] ?? '' : null
    const isIndentedCode =
      previous !== null && next !== null && INDENTED_RE.test(previous) && INDENTED_RE.test(next)

    let extra = 0
    if (!isIndentedCode && (previous !== null || next !== null)) {
      if (previous === null) extra = runLength
      else extra = Math.max(0, runLength - 1)
    }

    if (extra <= 0) {
      out.push(...lines.slice(index, end))
      index = end
      continue
    }

    if (previous === null) {
      for (let count = 0; count < extra; count += 1) out.push(BLANK_PARAGRAPH_TOKEN, '')
    } else {
      out.push('')
      for (let count = 0; count < extra; count += 1) out.push(BLANK_PARAGRAPH_TOKEN, '')
    }
    index = end
  }

  return out.join('\n')
}

export interface SnapshotBlockLike {
  flavour?: string
  props?: Record<string, unknown>
  children?: SnapshotBlockLike[]
}

type SnapshotBlocks = SnapshotBlockLike | SnapshotBlockLike[]

function asBlockList(blocks: SnapshotBlocks): SnapshotBlockLike[] {
  return Array.isArray(blocks) ? blocks : [blocks]
}

interface TextPropsLike {
  '$blocksuite:internal:text$'?: boolean
  delta?: Array<{ insert?: unknown }>
  [key: string]: unknown
}

function blockText(props: Record<string, unknown>): string {
  const text = props.text as TextPropsLike | undefined
  if (!text || typeof text !== 'object' || !Array.isArray(text.delta)) return ''
  return text.delta
    .map((item) => (typeof item?.insert === 'string' ? item.insert : ''))
    .join('')
}

function setBlockText(props: Record<string, unknown>, value: string): void {
  const current = props.text as TextPropsLike | undefined
  const delta = value ? [{ insert: value }] : []
  props.text =
    current && typeof current === 'object'
      ? { ...current, delta }
      : { '$blocksuite:internal:text$': true, delta }
}

function isTextParagraph(block: SnapshotBlockLike): boolean {
  if (block.flavour !== 'affine:paragraph' || !block.props) return false
  const type = block.props.type
  return type === 'text' || type === undefined
}

/** Restore sentinel paragraphs from `expandBlankParagraphs` to real empty paragraphs. */
export function stripBlankParagraphSentinels(blocks: SnapshotBlocks): void {
  for (const block of asBlockList(blocks)) {
    if (isTextParagraph(block) && block.props && blockText(block.props) === BLANK_PARAGRAPH_TOKEN) {
      setBlockText(block.props, '')
    }
    if (block.children?.length) stripBlankParagraphSentinels(block.children)
  }
}

/**
 * GFM only recognizes `[ ]` / `[x]` as a task-list marker when non-whitespace
 * content follows it on the same line. Empty todo items therefore need a
 * temporary token before BlockSuite parses the Markdown, otherwise they turn
 * into bulleted list items containing the literal text "[ ]".
 *
 * Leave fenced code blocks untouched.
 */
export function expandEmptyTaskListItems(markdown: string): string {
  if (!markdown) return markdown
  const lines = markdown.split('\n')
  let fence: string | null = null

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? ''
    const nextFence = toggleFence(fence, line)
    if (nextFence !== undefined) {
      fence = nextFence
      continue
    }
    if (fence) continue

    const match = EMPTY_TODO_LINE_RE.exec(line)
    if (!match) continue
    lines[index] = `${match[1]} ${EMPTY_TODO_TOKEN}${match[3]}`
  }

  return lines.join('\n')
}

/** Remove temporary empty-todo tokens after BlockSuite created the todo blocks. */
export function stripEmptyTodoSentinels(blocks: SnapshotBlocks): void {
  for (const block of asBlockList(blocks)) {
    if (
      block.flavour === 'affine:list' &&
      block.props &&
      block.props.type === 'todo' &&
      blockText(block.props) === EMPTY_TODO_TOKEN
    ) {
      setBlockText(block.props, '')
    }
    if (block.children?.length) stripEmptyTodoSentinels(block.children)
  }
}

function countImagesInLine(line: string): number {
  let count = 0
  mapOutsideCode(line, (text) => {
    count += (text.match(IMAGE_MARKDOWN_RE) ?? []).length
    return text
  })
  return count
}

function imageLinePrefix(line: string): string {
  const match = /^((?:[ \t]*>[ \t]?)*)/.exec(line)
  return match?.[1] ?? ''
}

function imageAlignMarker(prefix: string, align: ImageAlignment): string {
  return `${prefix}<!-- local-notes:image-align:${align} -->`
}

export interface ExtractedImageAlignments {
  markdown: string
  alignments: Array<ImageAlignment | undefined>
}

/**
 * Read and strip local-notes image alignment comments before importing.
 * A marker applies to the next image occurrence in document order.
 */
export function extractImageAlignments(markdown: string): ExtractedImageAlignments {
  if (!markdown.includes('local-notes:image-align')) {
    return { markdown, alignments: [] }
  }
  const lines = markdown.split('\n')
  const out: string[] = []
  const pending: ImageAlignment[] = []
  const alignments: Array<ImageAlignment | undefined> = []
  let fence: string | null = null

  for (const line of lines) {
    const nextFence = toggleFence(fence, line)
    if (nextFence !== undefined) {
      fence = nextFence
      out.push(line)
      continue
    }
    if (fence) {
      out.push(line)
      continue
    }

    const marker = IMAGE_ALIGN_MARKER_RE.exec(line)
    if (marker) {
      pending.push(normalizeImageAlignment(marker[2]))
      continue
    }

    out.push(line)
    let count = countImagesInLine(line)
    while (count > 0) {
      alignments.push(pending.length ? pending.shift() : undefined)
      count -= 1
    }
  }

  return { markdown: out.join('\n'), alignments }
}

/** Insert image-alignment comments before matching Markdown image lines on export. */
export function insertImageAlignments(
  markdown: string,
  alignments: Array<ImageAlignment | undefined>,
): string {
  if (!alignments.some((align) => normalizeImageAlignment(align) !== 'center')) {
    return markdown
  }
  const lines = markdown.split('\n')
  const out: string[] = []
  let fence: string | null = null
  let imageIndex = 0

  for (const line of lines) {
    const nextFence = toggleFence(fence, line)
    if (nextFence !== undefined) {
      fence = nextFence
      out.push(line)
      continue
    }
    if (fence) {
      out.push(line)
      continue
    }

    const count = countImagesInLine(line)
    if (count === 0) {
      out.push(line)
      continue
    }

    const lineAlignments = Array.from({ length: count }, (_, offset) =>
      normalizeImageAlignment(alignments[imageIndex + offset]),
    )
    imageIndex += count
    if (lineAlignments.some((align) => align !== 'center')) {
      const prefix = imageLinePrefix(line)
      for (const align of lineAlignments) {
        out.push(imageAlignMarker(prefix, align))
      }
    }
    out.push(line)
  }

  return out.join('\n')
}

/** Read image block alignment in snapshot order for export. */
export function collectImageAlignments(
  blocks: SnapshotBlocks,
): Array<ImageAlignment | undefined> {
  const result: Array<ImageAlignment | undefined> = []
  const visit = (items: SnapshotBlockLike[]) => {
    for (const block of items) {
      if (block.flavour === 'affine:image') {
        result.push(normalizeImageAlignment(block.props?.align))
      }
      if (block.children?.length) visit(block.children)
    }
  }
  visit(asBlockList(blocks))
  return result
}

/** Attach alignment props to every imported image block so the model persists it. */
export function applyImageAlignments(
  blocks: SnapshotBlocks,
  alignments: Array<ImageAlignment | undefined>,
): void {
  let imageIndex = 0
  const visit = (items: SnapshotBlockLike[]) => {
    for (const block of items) {
      if (block.flavour === 'affine:image') {
        if (!block.props) block.props = {}
        block.props.align = normalizeImageAlignment(alignments[imageIndex])
        imageIndex += 1
      }
      if (block.children?.length) visit(block.children)
    }
  }
  visit(asBlockList(blocks))
}

/**
 * Mark empty text paragraphs in an export snapshot with the blank-line token.
 * The adapter writes them as standalone paragraphs; `restoreBlankParagraphs`
 * turns them back into the exact number of blank lines.
 */
export function markEmptyParagraphs(blocks: SnapshotBlocks): void {
  for (const block of asBlockList(blocks)) {
    if (isTextParagraph(block) && block.props && blockText(block.props).length === 0) {
      setBlockText(block.props, BLANK_PARAGRAPH_TOKEN)
    }
    if (block.children?.length) markEmptyParagraphs(block.children)
  }
}

/** Convert exported blank-paragraph sentinel lines back to Markdown blank lines. */
export function restoreBlankParagraphs(markdown: string): string {
  if (!markdown.includes(BLANK_PARAGRAPH_TOKEN)) return markdown
  const lines = markdown.split('\n')
  const hasContent = lines.some((line) => !isBlankLine(line) && !isTokenLine(line))
  if (!hasContent) return ''

  const out: string[] = []
  let index = 0
  while (index < lines.length) {
    const line = lines[index] ?? ''
    if (!isBlankLine(line) && !isTokenLine(line)) {
      out.push(line)
      index += 1
      continue
    }

    let end = index
    let tokenCount = 0
    while (end < lines.length) {
      const current = lines[end] ?? ''
      if (isTokenLine(current)) {
        tokenCount += 1
        end += 1
        continue
      }
      if (isBlankLine(current)) {
        end += 1
        continue
      }
      break
    }

    if (tokenCount === 0) {
      out.push(...lines.slice(index, end))
      index = end
      continue
    }

    const hasBefore = out.some((item) => !isBlankLine(item))
    const hasAfter = end < lines.length
    if (hasBefore && hasAfter) {
      // One separator blank line plus one blank line per empty paragraph.
      for (let count = 0; count < tokenCount + 1; count += 1) out.push('')
    } else if (!hasBefore && hasAfter) {
      for (let count = 0; count < tokenCount; count += 1) out.push('')
    } else if (hasBefore && !hasAfter) {
      for (let count = 0; count < tokenCount + 1; count += 1) out.push('')
    } else {
      for (let count = 0; count < tokenCount; count += 1) out.push('')
    }
    index = end
  }

  return out.join('\n')
}

export interface ExtractedTableWidths {
  markdown: string
  widths: Array<number[] | undefined>
}

/**
 * Read and strip `local-notes:table-widths` HTML comments before importing.
 * Markers are paired with the next table by document order; the comments never
 * reach the BlockSuite adapter, so they are invisible in the rendered editor.
 */
export function extractTableWidths(markdown: string): ExtractedTableWidths {
  if (!markdown.includes('local-notes:table-widths')) {
    return { markdown, widths: [] }
  }
  const lines = markdown.split('\n')
  const out: string[] = []
  const widths: Array<number[] | undefined> = []
  let fence: string | null = null
  let tableIndex = 0
  let index = 0

  while (index < lines.length) {
    const line = lines[index] ?? ''
    const nextFence = toggleFence(fence, line)
    if (nextFence !== undefined) {
      fence = nextFence
      out.push(line)
      index += 1
      continue
    }
    if (fence) {
      out.push(line)
      index += 1
      continue
    }

    const marker = TABLE_WIDTH_MARKER_RE.exec(line)
    if (marker) {
      const parsed = parseWidths(marker[1] ?? '')
      let next = index + 1
      while (next < lines.length && isBlankLine(lines[next] ?? '')) next += 1
      const header = lines[next] ?? ''
      const delimiter = lines[next + 1] ?? ''
      if (parsed && header && !isBlankLine(header) && isTableDelimiterRow(delimiter)) {
        widths[tableIndex] = parsed
      }
      // Remove the marker and the blank line we inserted after it on export.
      index += 1
      if (index < lines.length && isBlankLine(lines[index] ?? '')) index += 1
      continue
    }

    if (!INDENTED_RE.test(line) && isTableDelimiterRow(line)) tableIndex += 1
    out.push(line)
    index += 1
  }

  return { markdown: out.join('\n'), widths }
}

/** Apply parsed column widths to the matching table blocks in snapshot order. */
export function applyTableWidths(
  blocks: SnapshotBlocks,
  widths: Array<number[] | undefined>,
): void {
  if (!widths.some((item) => item?.some((value) => value > 0))) return
  let tableIndex = 0
  const visit = (items: SnapshotBlockLike[]) => {
    for (const block of items) {
      if (block.flavour === 'affine:table') {
        const target = widths[tableIndex]
        if (target?.length) applyTableWidth(block, target)
        tableIndex += 1
      }
      if (block.children?.length) visit(block.children)
    }
  }
  visit(asBlockList(blocks))
}

interface SnapshotColumn {
  order?: string
  width?: number
  [key: string]: unknown
}

function sortedTableColumns(block: SnapshotBlockLike): SnapshotColumn[] {
  const columns = block.props?.columns as Record<string, SnapshotColumn> | undefined
  if (!columns || typeof columns !== 'object') return []
  return Object.values(columns).sort((a, b) => (a.order ?? '').localeCompare(b.order ?? ''))
}

function applyTableWidth(block: SnapshotBlockLike, widths: number[]): void {
  const columns = sortedTableColumns(block)
  columns.forEach((column, index) => {
    const width = widths[index]
    if (typeof width === 'number' && width > 0) {
      column.width = Math.min(MAX_TABLE_WIDTH, Math.round(width))
    }
  })
}

/** Read custom column widths from table blocks in snapshot order for export. */
export function collectTableWidths(
  blocks: SnapshotBlocks,
): Array<number[] | undefined> {
  const result: Array<number[] | undefined> = []
  const visit = (items: SnapshotBlockLike[]) => {
    for (const block of items) {
      if (block.flavour === 'affine:table') {
        const columns = sortedTableColumns(block)
        const widths = columns.map((column) =>
          typeof column.width === 'number' && column.width > 0
            ? Math.min(MAX_TABLE_WIDTH, Math.round(column.width))
            : 0,
        )
        result.push(widths.some((value) => value > 0) ? widths : undefined)
      }
      if (block.children?.length) visit(block.children)
    }
  }
  visit(asBlockList(blocks))
  return result
}

/** Insert table-width marker comments before matching Markdown tables on export. */
export function insertTableWidths(
  markdown: string,
  widths: Array<number[] | undefined>,
): string {
  if (!widths.some((item) => item?.some((value) => value > 0))) return markdown
  const lines = markdown.split('\n')
  const out: string[] = []
  let fence: string | null = null
  let tableIndex = 0
  let index = 0

  while (index < lines.length) {
    const line = lines[index] ?? ''
    const nextFence = toggleFence(fence, line)
    if (nextFence !== undefined) {
      fence = nextFence
      out.push(line)
      index += 1
      continue
    }
    if (fence) {
      out.push(line)
      index += 1
      continue
    }

    const nextLine = lines[index + 1] ?? ''
    if (!INDENTED_RE.test(line) && line.includes('|') && isTableDelimiterRow(nextLine)) {
      const tableWidths = widths[tableIndex]
      tableIndex += 1
      if (tableWidths?.some((value) => value > 0)) {
        out.push(`<!-- local-notes:table-widths: ${tableWidths.join(',')} -->`, '')
      }
    }
    out.push(line)
    index += 1
  }

  return out.join('\n')
}
