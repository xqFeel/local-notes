import { describe, expect, it } from 'vitest'

import { decodeWikiLinks, encodeWikiLinks, parseWikiHref } from './wiki-links'

describe('wiki links', () => {
  it('encodes plain, aliased and anchored links', () => {
    const source = '[[需求]]、[[需求|别名]]、[[需求#^blk-1]]'
    const encoded = encodeWikiLinks(source)

    expect(encoded).toContain('[需求](wiki:')
    expect(encoded).toContain('[别名](wiki:')
    expect(encoded).toContain('[需求#^blk-1](wiki:')
  })

  it('round-trips links', () => {
    const source = '参见 [[需求]]、[[需求#^blk-1|别名]]。'
    expect(decodeWikiLinks(encodeWikiLinks(source))).toBe(source)
  })

  it('parses wiki hrefs back into target, anchor and alias', () => {
    expect(parseWikiHref('wiki:%E9%9C%80%E6%B1%82%23%5Eblk-1%7C%E5%88%AB%E5%90%8D')).toEqual({
      inner: '需求#^blk-1|别名',
      target: '需求',
      anchor: '^blk-1',
      alias: '别名',
    })
    expect(parseWikiHref('https://example.com')).toBeNull()
  })

  it('does not touch code fences or inline code', () => {
    const source = '```\n[[不解析]]\n```\n`[[也不解析]]` [[解析]]'
    expect(decodeWikiLinks(encodeWikiLinks(source))).toBe(
      '```\n[[不解析]]\n```\n`[[也不解析]]` [[解析]]',
    )
  })
})
