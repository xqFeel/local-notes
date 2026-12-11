import { describe, expect, it } from 'vitest'

import {
  entryByPath,
  localReferenceExportMatcher,
  localReferenceImportMatcher,
  normalizeDocPath,
  setReferenceIndex,
} from './doc-references'

const entries = [
  { note_id: 'note-aaaaaaaa', path: '工作/需求.md', title: '需求' },
  { note_id: 'note-bbbbbbbb', path: '其他.md', title: '其他' },
]

describe('doc references', () => {
  it('normalizes relative paths', () => {
    expect(normalizeDocPath('./工作/需求.md#设计')).toBe('工作/需求.md')
    expect(normalizeDocPath('%E5%B7%A5%E4%BD%9C/%E9%9C%80%E6%B1%82.md')).toBe(
      '工作/需求.md',
    )
    expect(normalizeDocPath('/工作/需求.md')).toBe('工作/需求.md')
  })

  it('imports local markdown links as references', () => {
    setReferenceIndex(entries)
    const link = {
      type: 'link',
      url: './工作/需求.md',
      children: [{ type: 'text', value: '需求' }],
    }

    expect(localReferenceImportMatcher.match(link as never)).toBe(true)
    expect(localReferenceImportMatcher.toDelta(link as never)).toEqual([
      {
        insert: ' ',
        attributes: {
          reference: {
            type: 'LinkedPage',
            pageId: 'note-aaaaaaaa',
            title: '需求',
          },
        },
      },
    ])
  })

  it('keeps unknown local links as normal links', () => {
    setReferenceIndex(entries)
    const link = {
      type: 'link',
      url: './未知.md',
      children: [{ type: 'text', value: '未知' }],
    }

    expect(localReferenceImportMatcher.toDelta(link as never)).toEqual([
      { insert: '未知', attributes: { link: './未知.md' } },
    ])
  })

  it('exports references as plain relative links', () => {
    setReferenceIndex(entries, '工作/来源.md')
    const ast = localReferenceExportMatcher.toAST({
      insert: ' ',
      attributes: {
        reference: {
          pageId: 'note-aaaaaaaa',
          title: '需求',
        },
      },
    })

    expect(ast).toEqual({
      type: 'link',
      url: './需求.md',
      children: [{ type: 'text', value: '需求' }],
    })
    expect(ast).not.toHaveProperty('title')
  })

  it('resolves links relative to the current document', () => {
    setReferenceIndex(entries, '工作/来源.md')
    expect(entryByPath('./需求.md')).toBeUndefined()
    expect(
      localReferenceImportMatcher.toDelta({
        type: 'link',
        url: './需求.md',
        children: [{ type: 'text', value: '需求' }],
      } as never),
    ).toEqual([
      {
        insert: ' ',
        attributes: {
          reference: {
            type: 'LinkedPage',
            pageId: 'note-aaaaaaaa',
            title: '需求',
          },
        },
      },
    ])
  })

  it('looks up paths after indexing', () => {
    setReferenceIndex(entries)
    expect(entryByPath('./工作/需求.md')?.note_id).toBe('note-aaaaaaaa')
    expect(entryByPath('其他.md')?.title).toBe('其他')
  })
})
