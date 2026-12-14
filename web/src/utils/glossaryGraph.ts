export interface GlossaryGraphNode {
  id: string
  position: { x: number; y: number }
  data: { term: string; key: string }
}

export interface GlossaryGraphEdge {
  id: string
  source: string
  target: string
}

export interface GlossaryComposeResult {
  text: string
  error: string
  warnings: string[]
  count: number
}

/**
 * Build the glossary paragraph from connected nodes only.
 * Ordering is topological; ready nodes are ordered by canvas y, then x.
 */
export function composeGlossary(
  nodes: GlossaryGraphNode[],
  edges: GlossaryGraphEdge[],
): GlossaryComposeResult {
  const warnings: string[] = []
  const fail = (error: string): GlossaryComposeResult => ({
    text: '',
    error,
    warnings,
    count: 0,
  })

  const byId = new Map(nodes.map((node) => [node.id, node]))
  const validEdges = edges.filter(
    (edge) =>
      byId.has(edge.source) &&
      byId.has(edge.target) &&
      edge.source !== edge.target,
  )
  if (!validEdges.length) {
    return fail('先用连线把术语节点连接起来。')
  }

  const touched = new Set<string>()
  const children = new Map<string, string[]>()
  const indegree = new Map<string, number>()
  for (const edge of validEdges) {
    touched.add(edge.source)
    touched.add(edge.target)
    children.set(edge.source, [...(children.get(edge.source) ?? []), edge.target])
    indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1)
  }

  const compare = (left: string, right: string) => {
    const a = byId.get(left)
    const b = byId.get(right)
    const dy = (a?.position.y ?? 0) - (b?.position.y ?? 0)
    if (dy !== 0) return dy
    return (a?.position.x ?? 0) - (b?.position.x ?? 0)
  }

  const ready = nodes
    .filter((node) => touched.has(node.id) && !indegree.get(node.id))
    .map((node) => node.id)
    .sort(compare)
  if (!ready.length) return fail('连线里有环，调整后再生成。')

  const order: string[] = []
  while (ready.length) {
    const id = ready.shift() as string
    order.push(id)
    for (const child of children.get(id) ?? []) {
      const next = (indegree.get(child) ?? 0) - 1
      indegree.set(child, next)
      if (next === 0) {
        ready.push(child)
        ready.sort(compare)
      }
    }
  }

  if (order.length < touched.size) {
    return fail('连线里有环，调整后再生成。')
  }

  const terms: string[] = []
  for (const id of order) {
    const term = byId.get(id)?.data.term.trim()
    if (!term) {
      warnings.push('有节点缺少术语，已跳过。')
      continue
    }
    terms.push(term)
  }
  if (!terms.length) return fail('没有可生成的术语。')

  return {
    text: terms.join('、'),
    error: '',
    warnings,
    count: terms.length,
  }
}
