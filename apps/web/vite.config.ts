import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, URL } from 'node:url'

import { vanillaExtractPlugin } from '@vanilla-extract/vite-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig, transformWithEsbuild, type Plugin } from 'vite'

import { blocksuiteZh, blocksuiteZhEsbuild } from './vite-plugins/blocksuite-zh'

const backendUrl = process.env.NOTES_BACKEND_URL ?? 'http://127.0.0.1:9777'
const backendWsUrl = backendUrl.replace(/^http/, 'ws')

/**
 * BlockSuite 0.22 ships CSS-in-TS (`*.css.ts`). Vite's dependency pre-bundler
 * would compile those files with esbuild and skip vanilla-extract, so keep
 * BlockSuite packages out of optimizeDeps and let the Vite plugin handle them.
 */
function blocksuiteScopeDirs(): string[] {
  const dirs: string[] = []
  let dir = dirname(fileURLToPath(import.meta.url))
  while (true) {
    dirs.push(join(dir, 'node_modules', '@blocksuite'))
    dirs.push(join(dir, 'node_modules', '@blocksuite', 'affine', 'node_modules', '@blocksuite'))
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return dirs
}

function blocksuitePackageNames(): string[] {
  const names = new Set<string>()
  for (const root of blocksuiteScopeDirs()) {
    try {
      for (const entry of readdirSync(root, { withFileTypes: true })) {
        // pnpm links packages as symlinks; npm uses real directories.
        if (existsSync(join(root, entry.name, 'package.json'))) {
          names.add(`@blocksuite/${entry.name}`)
        }
      }
    } catch {
      // Optional nested directory during a clean install.
    }
  }
  return [...names]
}

function findBlocksuitePackage(pkg: string, importer?: string): string | null {
  let dir = importer ? dirname(importer) : process.cwd()
  while (true) {
    const candidate = join(dir, 'node_modules', ...pkg.split('/'))
    if (existsSync(join(candidate, 'package.json'))) return candidate
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return null
}

function resolveBlocksuiteDist(source: string, importer?: string): string | null {
  if (!source.startsWith('@blocksuite/')) return null
  const parts = source.split('/')
  const pkg = parts.slice(0, 2).join('/')
  const subpath = parts.slice(2).join('/')
  const dir = findBlocksuitePackage(pkg, importer)
  if (!dir) return null

  let exported = `./src/${subpath || 'index'}.ts`
  try {
    const pkgJson = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
      exports?: Record<string, unknown>
    }
    const key = subpath ? `./${subpath}` : '.'
    const value = pkgJson.exports?.[key]
    if (typeof value === 'string') exported = value
    else if (value && typeof value === 'object') {
      const record = value as Record<string, unknown>
      const candidate = record.import ?? record.default ?? record.types
      if (typeof candidate === 'string') exported = candidate
    }
  } catch {
    // Fall through to the conventional path.
  }

  const mapped = exported.replace(/^\.\/src\//, './dist/').replace(/\.tsx?$/, '.js')
  const absolute = join(dir, mapped)
  if (existsSync(absolute)) return absolute

  const candidates = [
    join(dir, 'dist', `${subpath}.js`),
    join(dir, 'dist', subpath, 'index.js'),
    join(dir, 'dist', 'index.js'),
  ]
  return candidates.find((candidate) => existsSync(candidate)) ?? null
}

function blocksuiteDistEsbuild() {
  return {
    name: 'custom-notes:blocksuite-dist-esbuild',
    setup(build: {
      onResolve: (
        options: { filter: RegExp },
        callback: (args: { path: string; importer?: string; resolveDir?: string }) =>
          | { path: string }
          | null
          | undefined,
      ) => void
    }) {
      build.onResolve({ filter: /^@blocksuite\// }, (args) => {
        const importer = args.importer || (args.resolveDir ? join(args.resolveDir, 'x.js') : undefined)
        const resolved = resolveBlocksuiteDist(args.path, importer)
        return resolved ? { path: resolved } : null
      })
    },
  }
}

function blocksuiteEsbuild(): Plugin {
  return {
    name: 'custom-notes:blocksuite-esbuild',
    enforce: 'pre',
    async transform(code, id) {
      // Vite appends ?v=<hash> to node_modules modules; the query is not part
      // of the file name.
      const file = id.split('?', 1)[0]
      if (!/node_modules[\\/]@blocksuite[\\/].*[\\/]dist[\\/].*\.js$/.test(file)) {
        return null
      }
      return transformWithEsbuild(code, file, {
        target: 'es2020',
        loader: 'js',
      })
    },
  }
}

function blocksuiteDist(): Plugin {
  return {
    name: 'custom-notes:blocksuite-dist',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source.endsWith('.css.js') && importer?.includes('/node_modules/@blocksuite/')) {
        const marker = '/dist/'
        const index = importer.indexOf(marker)
        if (index >= 0) {
          const packageDir = importer.slice(0, index)
          const relative = importer.slice(index + marker.length)
          const sourceFile = join(
            packageDir,
            'src',
            relative.replace(/\.css\.js$/, '.css.ts'),
          )
          if (existsSync(sourceFile)) return sourceFile
          const nested = resolveBlocksuiteDist(source, importer)
          if (nested) return nested
        }
      }
      return resolveBlocksuiteDist(source, importer)
    },
  }
}

export default defineConfig({
  plugins: [blocksuiteDist(), blocksuiteEsbuild(), vanillaExtractPlugin(), react(), blocksuiteZh()],
  optimizeDeps: {
    exclude: blocksuitePackageNames(),
    esbuildOptions: {
      target: 'es2020',
      plugins: [blocksuiteDistEsbuild(), blocksuiteZhEsbuild()],
    },
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    chunkSizeWarningLimit: 1200,
  },
  preview: {
    host: '0.0.0.0',
    port: 9888,
    strictPort: true,
    proxy: {
      '/api': { target: backendUrl, changeOrigin: true },
      '/ws': { target: backendWsUrl, ws: true },
    },
  },
  server: {
    host: '0.0.0.0',
    port: 9888,
    strictPort: true,
    warmup: {
      clientFiles: [
        './src/modules/editor/containers/BlockSuiteEditorContainer.tsx',
        '../../packages/editor/src/blocksuite/document.ts',
      ],
    },
    proxy: {
      '/api': {
        target: backendUrl,
        changeOrigin: true,
      },
      '/ws': {
        target: backendWsUrl,
        ws: true,
      },
    },
  },
})
