import { readFile } from 'node:fs/promises'

import type { Plugin as EsbuildPlugin } from 'esbuild'
import type { Plugin } from 'vite'

import { BLOCKSUITE_ZH, BLOCKSUITE_ZH_RAW } from './blocksuite-zh-dict'

const BLOCKSUITE_MODULE_RE = /node_modules[\\/]@blocksuite[\\/].*\.js$/
const ENABLED = process.env.BLOCKSUITE_ZH !== '0'

function quoteSingle(value: string): string {
  return `'${value
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')}'`
}

function quoteTemplate(value: string): string {
  return `\`${value
    .replace(/\\/g, '\\\\')
    .replace(/`/g, '\\`')
    .replace(/\$\{/g, '\\${')}\``
}

const REPLACEMENTS = Object.entries(BLOCKSUITE_ZH).map(([english, chinese]) => {
  const variants = [
    JSON.stringify(english),
    quoteSingle(english),
    quoteTemplate(english),
  ]
  return { variants, chinese }
})

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function translateBlockSuite(code: string): string {
  if (!ENABLED) return code
  let result = code
  for (const { variants, chinese } of REPLACEMENTS) {
    for (const variant of variants) {
      if (!result.includes(variant)) continue

      if (variant.startsWith('"')) {
        // TypeScript enums compile to `Enum["Bold"]`; translating those keys
        // would remove the enum member and break zod defaults. Only translate
        // double-quoted literals that are not bracket keys.
        const pattern = new RegExp(`(?<!\\[)${escapeRegExp(variant)}(?!\\])`, 'g')
        result = result.replace(pattern, JSON.stringify(chinese))
      } else {
        const target = variant.startsWith("'")
          ? quoteSingle(chinese)
          : quoteTemplate(chinese)
        result = result.split(variant).join(target)
      }
    }
  }

  for (const [english, chinese] of Object.entries(BLOCKSUITE_ZH_RAW)) {
    if (!result.includes(english)) continue
    result = result.split(english).join(chinese)
  }
  return result
}

/** Rollup/Vite transform for production build and non-prebundled modules. */
export function blocksuiteZh(): Plugin {
  return {
    name: 'custom-notes:blocksuite-zh',
    enforce: 'pre',
    transform(code, id) {
      // Strip Vite's ?v=<hash> cache-busting query before matching the path.
      if (!BLOCKSUITE_MODULE_RE.test(id.split('?', 1)[0])) return null
      const translated = translateBlockSuite(code)
      return translated === code ? null : { code: translated, map: null }
    },
  }
}

/** esbuild plugin so `optimizeDeps` prebundles the translated strings in dev. */
export function blocksuiteZhEsbuild(): EsbuildPlugin {
  return {
    name: 'custom-notes:blocksuite-zh',
    setup(build) {
      if (!ENABLED) return
      build.onLoad({ filter: /node_modules[\\/]@blocksuite[\\/].*\.js$/ }, async (args) => {
        const code = await readFile(args.path, 'utf8')
        return {
          contents: translateBlockSuite(code),
          loader: 'js',
        }
      })
    },
  }
}
