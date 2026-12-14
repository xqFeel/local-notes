import { describe, expect, it } from 'vitest'

import { parseGlossaryMarkdown } from './parse'

describe('parseGlossaryMarkdown', () => {
  it('parses types, terms, tags and multi-line descriptions', () => {
    const markdown = [
      '---',
      'title: glossary',
      '---',
      '# 代码生成',
      '',
      '## type-safety',
      '',
      '![image](assets/a.png)',
      '',
      '**术语**: 类型安全',
      '**标签**: code, types, code',
      '**说明**: 第一段。',
      '',
      '```ts',
      'const x: number = 1',
      '## 这不是标题',
      '**说明**: 这不是字段',
      '```',
      '',
      '# 提示词工程',
      '',
      '## cot',
      '',
      '**术语**：思维链CoT',
      '**说明**：分步推理。',
    ].join('\n')

    const file = parseGlossaryMarkdown(markdown, '术语库/示例.md')
    expect(file.name).toBe('示例.md')
    expect(file.groups.map((group) => group.type)).toEqual([
      '代码生成',
      '提示词工程',
    ])

    const first = file.groups[0].terms[0]
    expect(first).toMatchObject({
      key: '术语库/示例.md#L6',
      term: '类型安全',
      tags: ['code', 'types'],
      type: '代码生成',
    })
    expect(first.description).toContain('第一段。')
    expect(first.description).toContain('## 这不是标题')
    expect(first.description).toContain('**说明**: 这不是字段')

    const second = file.groups[1].terms[0]
    expect(second.term).toBe('思维链CoT')
    expect(second.tags).toEqual([])
    expect(second.description).toBe('分步推理。')
  })

  it('skips blocks without a 术语 field', () => {
    const markdown = [
      '# 类型',
      '## image-only',
      '![image](assets/a.png)',
      '## valid',
      '**术语**: 有效术语',
    ].join('\n')

    const file = parseGlossaryMarkdown(markdown, 'demo.md')
    expect(file.groups).toHaveLength(1)
    expect(file.groups[0].terms.map((term) => term.term)).toEqual(['有效术语'])
  })

  it('falls back to the file stem when there is no H1', () => {
    const markdown = ['## term', '**术语**: 兜底类型'].join('\n')
    const file = parseGlossaryMarkdown(markdown, 'dir/未分类.md')
    expect(file.groups[0].type).toBe('未分类')
    expect(file.groups[0].terms[0].term).toBe('兜底类型')
  })
})
