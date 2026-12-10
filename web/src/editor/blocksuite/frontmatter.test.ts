import { describe, expect, it } from 'vitest'

import { joinFrontmatter, splitFrontmatter } from './frontmatter'

describe('frontmatter', () => {
  it('splits and rejoins without changing bytes', () => {
    const source = '---\ntitle: 测试\ntags: [a]\n---\n\n# 正文\n'
    const split = splitFrontmatter(source)

    expect(split.raw).toBe('---\ntitle: 测试\ntags: [a]\n---\n')
    expect(split.title).toBe('测试')
    expect(split.body).toBe('\n# 正文\n')
    expect(split.leadingNewlines).toBe(1)
    expect(joinFrontmatter(split.raw, split.body)).toBe(source)
  })

  it('handles documents without frontmatter', () => {
    const split = splitFrontmatter('# 正文\n')
    expect(split.raw).toBe('')
    expect(split.body).toBe('# 正文\n')
    expect(split.title).toBeNull()
    expect(joinFrontmatter(split.raw, split.body)).toBe('# 正文\n')
  })
})
