import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { build, transform } from 'esbuild'

const root = fileURLToPath(new URL('../node_modules/@blocksuite', import.meta.url))
const dictEntry = fileURLToPath(new URL('../apps/web/vite-plugins/blocksuite-zh-dict.ts', import.meta.url))

async function loadDictionary() {
  const result = await build({
    entryPoints: [dictEntry],
    bundle: true,
    format: 'cjs',
    platform: 'node',
    write: false,
    logLevel: 'silent',
  })
  const module = { exports: {} }
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(
    module,
    module.exports,
    () => undefined,
  )
  return module.exports
}

const dictionary = await loadDictionary()
const replacements = []

function quoteSingle(value) {
  return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`
}
function quoteTemplate(value) {
  return `\`${value.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${')}\``
}
for (const [english, chinese] of Object.entries(dictionary.BLOCKSUITE_ZH ?? {})) {
  replacements.push({
    variants: [JSON.stringify(english), quoteSingle(english), quoteTemplate(english)],
    chinese,
  })
}
const rawReplacements = Object.entries(dictionary.BLOCKSUITE_ZH_RAW ?? {})

function translate(code) {
  let result = code
  for (const { variants, chinese } of replacements) {
    for (const variant of variants) {
      if (!result.includes(variant)) continue
      const target = variant.startsWith('"')
        ? JSON.stringify(chinese)
        : variant.startsWith("'")
          ? quoteSingle(chinese)
          : quoteTemplate(chinese)
      if (variant.startsWith('"')) {
        const escaped = variant.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        result = result.replace(new RegExp(`(?<!\\[)${escaped}(?!\\])`, 'g'), target)
      } else {
        result = result.split(variant).join(target)
      }
    }
  }
  for (const [english, chinese] of rawReplacements) {
    result = result.split(english).join(chinese)
  }
  return result
}

/**
 * Break known ESM cycles that only matter when Vite serves BlockSuite as
 * unbundled modules. The table UI logic must import the selection module
 * directly instead of going back through the table barrel.
 */
function breakKnownCycles(code, filePath) {
  const normalized = filePath.replace(/\\/g, '/')
  if (
    normalized.endsWith(
      '/@blocksuite/data-view/dist/view-presets/table/pc-virtual/table-view-ui-logic.js',
    )
  ) {
    return code.replace(
      'import { TableViewRowSelection } from "../../index.js";',
      'import { TableViewRowSelection } from "../selection.js";',
    )
  }
  return code
}

/**
 * Image blocks resolve their blob URL asynchronously. If the block is
 * re-rendered (for example when it is selected) before that resolves, Lit shows
 * the fallback card and never re-renders when the URL arrives. Subscribe to the
 * URL signal so the image comes back as soon as the blob is ready.
 */
function refreshImageWhenBlobUrlArrives(code, filePath) {
  const normalized = filePath.replace(/\\/g, '/')
  if (!normalized.endsWith('/@blocksuite/affine-block-image/dist/image-block.js')) {
    return code
  }
  const needle = 'this.disposables.add(this.resourceController.subscribe());'
  if (!code.includes(needle)) return code
  if (code.includes('this.resourceController.blobUrl$.subscribe')) return code
  return code.replace(
    needle,
    `${needle}\n      this.disposables.add(this.resourceController.blobUrl$.subscribe(() => this.requestUpdate()));`,
  )
}

/**
 * Paragraph/list rich text scrolls its caret into view using
 * `getViewportElement()`, which returns the nearest `.affine-page-viewport`.
 * In this app the actual scroll container is an ancestor outside that
 * viewport, so Enter-created empty blocks move the caret off-screen without
 * scrolling. Return the nearest scrollable ancestor of the viewport instead.
 */
function fixCaretScrollContainer(code, filePath) {
  const normalized = filePath.replace(/\\/g, '/')
  if (!normalized.endsWith('/@blocksuite/affine-shared/dist/utils/dom/viewport.js')) {
    return code
  }
  const needle =
    'return editorHost.closest(".affine-page-viewport") ?? editorHost.closest(".affine-edgeless-viewport");'
  if (!code.includes(needle)) return code
  return code.replace(
    needle,
    `const viewport = editorHost.closest(".affine-page-viewport") ?? editorHost.closest(".affine-edgeless-viewport");
  let container = viewport;
  while (container) {
    const overflowY = window.getComputedStyle(container).overflowY;
    if (overflowY === "auto" || overflowY === "scroll") return container;
    container = container.parentElement;
  }
  return viewport;`,
  )
}

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true })
  for (const entry of entries) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      await walk(path)
      continue
    }
    if (!path.endsWith('.js') || path.endsWith('.map')) continue
    if (!/[\\/]dist[\\/].*\.js$/.test(path)) continue
    const source = await readFile(path, 'utf8')
    const transpiled = await transform(source, {
      target: 'es2020',
      loader: 'js',
      legalComments: 'none',
    })
    const next = fixCaretScrollContainer(
      refreshImageWhenBlobUrlArrives(
        breakKnownCycles(translate(transpiled.code), path),
        path,
      ),
      path,
    )
    if (next !== source) {
      await writeFile(path, next)
      patched += 1
    }
  }
}

let patched = 0
await walk(root)
console.log(`[blocksuite-patch] patched ${patched} dist files`)
