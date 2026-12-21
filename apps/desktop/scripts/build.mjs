import { build } from 'esbuild'
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const desktopDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = resolve(desktopDir, '..', '..')
const distDir = join(desktopDir, 'dist')
const webDist = join(repoRoot, 'apps', 'web', 'dist')

if (!existsSync(join(webDist, 'index.html'))) {
  throw new Error('apps/web/dist/index.html 不存在，请先在仓库根目录执行 pnpm run build')
}

rmSync(distDir, { recursive: true, force: true })
mkdirSync(distDir, { recursive: true })

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  sourcemap: false,
  logLevel: 'info',
}

// NestJS 后端会被整体打包进 server.cjs，由 Electron 主进程在同一 Node
// 运行时内加载；不依赖打包后的 node_modules。
await build({
  ...common,
  entryPoints: [join(repoRoot, 'apps', 'server', 'src', 'main.ts')],
  outfile: join(distDir, 'server.cjs'),
  tsconfig: join(repoRoot, 'apps', 'server', 'tsconfig.json'),
  define: {
    'process.env.NODE_ENV': '"production"',
  },
  external: [
    '@nestjs/websockets',
    '@nestjs/microservices',
    '@nestjs/platform-socket.io',
    '@nestjs/socket.io',
    'class-transformer',
    'class-validator',
    'cache-manager',
    '@fastify/static',
    '@grpc/grpc-js',
    '@grpc/proto-loader',
    'amqplib',
    'amqp-connection-manager',
    'kafkajs',
    'mqtt',
    'nats',
    'ioredis',
    'redis',
    'socket.io',
    'engine.io',
  ],
})

await build({
  ...common,
  entryPoints: [join(desktopDir, 'src', 'main.ts')],
  outfile: join(distDir, 'main.cjs'),
  tsconfig: join(desktopDir, 'tsconfig.json'),
  external: ['electron'],
})

await build({
  ...common,
  entryPoints: [join(desktopDir, 'src', 'preload.ts')],
  outfile: join(distDir, 'preload.cjs'),
  tsconfig: join(desktopDir, 'tsconfig.json'),
  external: ['electron'],
})

console.log('[desktop] built dist/main.cjs, dist/preload.cjs, dist/server.cjs')
