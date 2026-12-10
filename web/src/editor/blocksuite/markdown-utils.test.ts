import { describe, expect, it } from 'vitest'

import { collapseBlankLines } from './markdown-utils'

describe('collapseBlankLines', () => {
  it('collapses extra blank lines outside code', () => {
    expect(collapseBlankLines('a\n\n\n\nb\n')).toBe('a\n\nb\n')
  })

  it('keeps blank lines inside fenced code', () => {
    const source = '```\na\n\n\nb\n```\n'
    expect(collapseBlankLines(source)).toBe(source)
  })
})
