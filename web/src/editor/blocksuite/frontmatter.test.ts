import { describe, expect, it } from 'vitest'

import { joinFrontmatter, setFrontmatterTitle, splitFrontmatter } from './frontmatter'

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

  it('updates an existing title and keeps other fields', () => {
    const source = '---\ntitle: 旧标题\ntags: [a]\n---\n\n# 正文\n'
    const next = setFrontmatterTitle(source, '新标题')
    expect(next).toBe('---\ntitle: "新标题"\ntags: [a]\n---\n\n# 正文\n')
    expect(splitFrontmatter(next).title).toBe('新标题')
  })

  it('adds frontmatter when the document has none', () => {
    const next = setFrontmatterTitle('# 正文\n', '带: 冒号')
    expect(next).toBe('---\ntitle: "带: 冒号"\n---\n# 正文\n')
    expect(splitFrontmatter(next).title).toBe('带: 冒号')
  })
})
