export type ImageAlignment = 'left' | 'center' | 'right'

export const IMAGE_ALIGNMENTS: readonly ImageAlignment[] = ['left', 'center', 'right']

/** BlockSuite page images are centered by default; unknown values fall back to center. */
export function normalizeImageAlignment(value: unknown): ImageAlignment {
  return value === 'left' || value === 'right' || value === 'center'
    ? value
    : 'center'
}
