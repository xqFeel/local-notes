import type {
  ActivityEdge,
  ActivityFrame,
  ActivityNode,
  ActivityNodeKind,
} from '../store/activityStore'
import { EDGE_STYLES } from './edgeTheme'

function escapeLabel(value: string) {
  return value.replace(/\s+/g, ' ').replace(/"/g, "'").trim() || '未命名'
}

function nodeShape(id: string, kind: ActivityNodeKind, label: string) {
  const text = `"${escapeLabel(label)}"`
  if (kind === 'decision') return `${id}{${text}}`
  if (kind === 'service') return `${id}[[${text}]]`
  if (kind === 'data') return `${id}[(${text})]`
  if (kind === 'result') return `${id}([${text}])`
  return `${id}[${text}]`
}

export function activityToMermaid(
  frames: ActivityFrame[],
  nodes: ActivityNode[],
  edges: ActivityEdge[],
) {
  const ids = new Map(nodes.map((node, index) => [node.id, `n${index + 1}`]))
  const lines = ['flowchart TD']

  const loose = nodes.filter((node) => !node.parentId)
  for (const node of loose) {
    const id = ids.get(node.id)
    if (id) lines.push(`  ${nodeShape(id, node.kind, node.label)}`)
  }

  for (const frame of frames) {
    const children = nodes.filter((node) => node.parentId === frame.id)
    lines.push(`  subgraph ${frame.id}["${escapeLabel(frame.title)}"]`)
    for (const node of children) {
      const id = ids.get(node.id)
      if (!id) continue
      lines.push(`    ${nodeShape(id, node.kind, node.label)}`)
    }
    lines.push('  end')
  }

  let edgeIndex = 0
  for (const edge of edges) {
    const source = ids.get(edge.source)
    const target = ids.get(edge.target)
    if (!source || !target) continue
    const style = EDGE_STYLES[edge.type]
    const label = edge.label || style.label || ''
    lines.push(`  ${source} -->|${escapeLabel(label)}| ${target}`)
    const dash = style.dash ? `,stroke-dasharray:${style.dash}` : ''
    lines.push(`  linkStyle ${edgeIndex} stroke:${style.color},stroke-width:1.8px${dash}`)
    edgeIndex += 1
  }

  return lines.join('\n')
}

export function activityToMarkdown(
  frames: ActivityFrame[],
  nodes: ActivityNode[],
  edges: ActivityEdge[],
  title = '流程',
) {
  const heading = title.trim() || '流程'
  return [
    `# ${heading}`,
    '',
    '```mermaid',
    activityToMermaid(frames, nodes, edges),
    '```',
    '',
  ].join('\n')
}
