export interface OutlineItem {
  id: string
  level: number
  title: string
  line: number
  summary: string
}

const HEADING_RE = /^(#{1,6})\s+(.+?)\s*#*\s*$/
const FENCE_RE = /^\s*(```|~~~)/

function stripMarkdown(text: string): string {
  return text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[*_~>#]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function frontmatterEnd(lines: string[]): number {
  if (lines[0]?.trim() !== '---') return 0
  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index].trim() === '---' || lines[index].trim() === '...') {
      return index + 1
    }
  }
  return 0
}

export function extractOutline(markdown: string): OutlineItem[] {
  const lines = markdown.split(/\r?\n/)
  const start = frontmatterEnd(lines)
  const headings: Array<{ level: number; title: string; line: number; index: number }> = []
  let inFence = false

  for (let index = start; index < lines.length; index += 1) {
    const line = lines[index]
    if (FENCE_RE.test(line)) {
      inFence = !inFence
      continue
    }
    if (inFence) continue

    const match = HEADING_RE.exec(line)
    if (!match) continue
    const title = stripMarkdown(match[2])
    if (!title) continue
    headings.push({
      level: match[1].length,
      title,
      line: index + 1,
      index,
    })
  }

  return headings.map((heading, position) => {
    const next = headings[position + 1]?.index ?? lines.length
    const parts: string[] = []
    let inSummaryFence = false
    for (let index = heading.index + 1; index < next; index += 1) {
      const line = lines[index]
      if (FENCE_RE.test(line)) {
        inSummaryFence = !inSummaryFence
        continue
      }
      if (inSummaryFence) continue
      if (/^\s*\|/.test(line) || /^\s*<!--/.test(line) || /-->\s*$/.test(line)) continue
      const cleaned = stripMarkdown(line.replace(/^\s*(?:[-*+]|\d+\.)\s+/, ''))
      if (cleaned) parts.push(cleaned)
    }
    return {
      id: `heading-${heading.line}`,
      level: heading.level,
      title: heading.title,
      line: heading.line,
      summary: parts.join(' ').slice(0, 120),
    }
  })
}
