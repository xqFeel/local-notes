import { describe, expect, it } from 'vitest'

import { stripPageTitle } from './title'

describe('page title', () => {
  it('removes the synthetic page title heading', () => {
    expect(stripPageTitle('# Untitled\n\n# 正文\n', 'Untitled')).toBe('# 正文\n')
  })

  it('keeps a body heading that is not the page title', () => {
    expect(stripPageTitle('# 正文\n', 'Untitled')).toBe('# 正文\n')
  })
})
