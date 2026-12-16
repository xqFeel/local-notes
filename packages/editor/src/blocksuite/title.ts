import type { DocSnapshot } from '@blocksuite/store'

function titleFromSnapshot(snapshot: DocSnapshot): string {
  const props = snapshot.blocks.props as {
    title?: { delta?: Array<{ insert?: string }> }
  }
  const text = (props.title?.delta ?? [])
    .map((item) => item.insert ?? '')
    .join('')
    .trim()
  return text || 'Untitled'
}

export function pageTitleOf(snapshot: DocSnapshot): string {
  return titleFromSnapshot(snapshot)
}

interface PageTitleText {
  length: number
  replace: (index: number, length: number, content: string) => void
  toString: () => string
}

/**
 * The Markdown adapter leaves the page root title as "Untitled". Mirror the
 * note title here so the editing header matches the file name/frontmatter.
 * The synthetic title heading is stripped again on export.
 */
export function applyPageTitle(
  store: {
    root: unknown
    transact: (fn: () => void) => void
  },
  title: string,
): boolean {
  const root = store.root as {
    title?: PageTitleText
    props?: { title?: PageTitleText }
  } | null
  if (!root) return false

  const text = root.props?.title ?? root.title
  if (!text || typeof text.replace !== 'function') return false

  const next = title.trim()
  if (!next || text.toString() === next) return false

  store.transact(() => {
    text.replace(0, text.length, next)
  })
  return true
}

/**
 * BlockSuite's MarkdownAdapter writes the page title as the first H1.
 * The source Markdown keeps its own body, so remove that synthetic heading.
 */
export function stripPageTitle(markdown: string, title: string): string {
  if (!title) return markdown

  const heading = `# ${title}`
  if (markdown.startsWith(`${heading}\n\n`)) {
    return markdown.slice(heading.length + 2)
  }
  if (markdown.startsWith(`${heading}\n`)) {
    return markdown.slice(heading.length + 1)
  }
  return markdown
}
