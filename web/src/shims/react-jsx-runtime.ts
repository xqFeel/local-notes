/*
 * `@blocksuite/icons` ships a React icon variant that imports `react/jsx-runtime`.
 * The app never calls that variant (BlockSuite itself uses the Lit icons), so the
 * import only needs to resolve at build time. Keeping it here avoids adding React
 * as a dependency just to bundle dead code.
 */
export function jsx(): null {
  return null
}

export const jsxs = jsx

export const Fragment = Symbol.for('react.fragment')
