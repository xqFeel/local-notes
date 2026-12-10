import { describe, expect, it } from 'vitest'

import { restoreImagePaths } from './assets'

describe('image path restore', () => {
  it('restores the original path and alt text', () => {
    const restore = new Map([
      ['x.png', { src: '../assets/x.png', alt: '旧图' }],
    ])

    expect(
      restoreImagePaths('![x.png](assets/x.png)', restore),
    ).toBe('![旧图](../assets/x.png)')
  })

  it('restores the original image title', () => {
    const restore = new Map([
      ['x.png', { src: 'assets/x.png', alt: '图', title: 'source.pdf-1-1.png' }],
    ])

    expect(restoreImagePaths('![x](assets/x.png)', restore)).toBe(
      '![图](assets/x.png "source.pdf-1-1.png")',
    )
  })

  it('leaves unknown images untouched', () => {
    expect(
      restoreImagePaths('![](assets/unknown.png)', new Map()),
    ).toBe('![](assets/unknown.png)')
  })
})
