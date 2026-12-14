import { describe, expect, it } from 'vitest'

import {
  composeGlossary,
  type GlossaryGraphNode,
} from './glossaryGraph'

function node(id: string, term: string, y: number, x = 0): GlossaryGraphNode {
  return { id, position: { x, y }, data: { term, key: id } }
}

function edge(source: string, target: string) {
  return { id: `${source}-${target}`, source, target }
}

describe('composeGlossary', () => {
  it('ignores unconnected nodes', () => {
    const result = composeGlossary(
      [node('a', 'A', 0), node('b', 'B', 100), node('c', 'C', 200)],
      [edge('a', 'b')],
    )
    expect(result.text).toBe('A、B')
    expect(result.count).toBe(2)
  })

  it('orders branches by vertical position', () => {
    const result = composeGlossary(
      [node('a', 'A', 0), node('c', 'C', 100), node('b', 'B', 200)],
      [edge('a', 'b'), edge('a', 'c')],
    )
    expect(result.text).toBe('A、C、B')
  })

  it('keeps duplicate terms for different nodes', () => {
    const result = composeGlossary(
      [node('a', 'A', 0), node('b', 'A', 100)],
      [edge('a', 'b')],
    )
    expect(result.text).toBe('A、A')
  })

  it('rejects cycles', () => {
    const result = composeGlossary(
      [node('a', 'A', 0), node('b', 'B', 100)],
      [edge('a', 'b'), edge('b', 'a')],
    )
    expect(result.error).toContain('环')
    expect(result.text).toBe('')
  })

  it('asks for connections when there are no edges', () => {
    const result = composeGlossary([node('a', 'A', 0)], [])
    expect(result.error).toContain('连线')
  })
})
