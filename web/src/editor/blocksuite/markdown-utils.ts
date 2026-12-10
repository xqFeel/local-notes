const FENCE_RE = /^\s*(```|~~~)/

/**
 * Apply a line transform while leaving fenced code blocks and inline code
 * untouched. Wiki links / image paths must not be rewritten inside code.
 */
/**
 * Collapse runs of blank lines outside fenced code to a single blank line.
 * BlockSuite's Markdown exporter can add extra blank paragraphs around blocks.
 */
export function collapseBlankLines(markdown: string): string {
  const lines = markdown.split('\n')
  const output: string[] = []
  let inFence = false
  let blankRun = 0

  for (const line of lines) {
    if (FENCE_RE.test(line)) {
      inFence = !inFence
      blankRun = 0
      output.push(line)
      continue
    }
    if (inFence) {
      output.push(line)
      continue
    }
    if (line.trim() === '') {
      blankRun += 1
      if (blankRun > 1) continue
      output.push(line)
      continue
    }
    blankRun = 0
    output.push(line)
  }

  return output.join('\n')
}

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
