import { describe, expect, it } from 'vitest'

import {
  relativeAssetPath,
  resolveVaultRelative,
  vaultRootRelative,
} from './paths'

describe('resolveVaultRelative', () => {
  it('resolves assets next to the note', () => {
    expect(resolveVaultRelative('assets/x.png', 'dir/sub/note.md')).toBe(
      'dir/sub/assets/x.png',
    )
  })

  it('resolves parent segments inside the vault', () => {
    expect(resolveVaultRelative('../assets/x.png', 'dir/sub/note.md')).toBe(
      'dir/assets/x.png',
    )
  })

  it('treats a leading slash as vault root', () => {
    expect(resolveVaultRelative('/root/x.png', 'dir/note.md')).toBe('root/x.png')
  })

  it('decodes percent-encoded and Windows-style paths', () => {
    expect(resolveVaultRelative('a%20b%2Fx.png', 'dir/note.md')).toBe(
      'dir/a b/x.png',
    )
    expect(resolveVaultRelative('assets\\x.png', 'dir/note.md')).toBe(
      'dir/assets/x.png',
    )
  })
})

describe('vaultRootRelative', () => {
  it('returns vault-relative paths for fallback', () => {
    expect(vaultRootRelative('dir/assets/x.png')).toBe('dir/assets/x.png')
    expect(vaultRootRelative('/root/x.png')).toBe('root/x.png')
  })

  it('rejects paths that escape the vault', () => {
    expect(vaultRootRelative('../outside.png')).toBe('')
  })
})

describe('relativeAssetPath', () => {
  it('produces a note-relative path for pasted assets', () => {
    expect(
      relativeAssetPath('dir/sub/note.md', 'dir/sub/assets/x.png'),
    ).toBe('assets/x.png')
  })

  it('walks up when the asset is outside the note directory', () => {
    expect(relativeAssetPath('dir/sub/note.md', 'dir/assets/x.png')).toBe(
      '../assets/x.png',
    )
  })

  it('handles notes at the vault root', () => {
    expect(relativeAssetPath('note.md', 'assets/x.png')).toBe('assets/x.png')
  })
})
