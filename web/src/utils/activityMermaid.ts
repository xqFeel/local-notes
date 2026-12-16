import type {
  ActivityEdge,
  ActivityEdgeType,
  ActivityFrame,
  ActivityNode,
  ActivityNodeKind,
} from '@/stores/activity'

const edgeStyles: Record<
  ActivityEdgeType,
  { color: string; dash?: string; label: string }
> = {
  flow: { color: '#3b82f6', label: '流转' },
  yes: { color: '#16a34a', label: 'Yes' },
  no: { color: '#64748b', label: 'No' },
  error: { color: '#dc2626', dash: '6 4', label: '异常' },
  async: { color: '#7c3aed', dash: '2 4', label: '异步' },
  response: { color: '#16a34a', dash: '4 4', label: '响应' },
}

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
    const style = edgeStyles[edge.type]
    const label = edge.label || style.label
    lines.push(`  ${source} -->|${escapeLabel(label)}| ${target}`)
    const dash = style.dash ? `,stroke-dasharray:${style.dash}` : ''
    lines.push(
      `  linkStyle ${edgeIndex} stroke:${style.color},stroke-width:1.8px${dash}`,
    )
    edgeIndex += 1
  }

  return lines.join('\n')
}

export function activityToMarkdown(
  frames: ActivityFrame[],
  nodes: ActivityNode[],
  edges: ActivityEdge[],
) {
  return [
    '# 页面公共流程',
    '',
    '```mermaid',
    activityToMermaid(frames, nodes, edges),
    '```',
    '',
  ].join('\n')
}
