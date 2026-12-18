import 'reflect-metadata'
import { NestFactory } from '@nestjs/core'
import { ExpressAdapter, type NestExpressApplication } from '@nestjs/platform-express'
import express, { type NextFunction, type Request, type Response } from 'express'
import { existsSync, statSync } from 'node:fs'
import type { Server } from 'node:http'
import { join, resolve } from 'node:path'
import { AppModule } from './app.module'
import { initContext } from './context'
import { ApiExceptionFilter, errorBody } from './errors'
import { isInside } from './vault/paths'

function installSpaFallback(
  expressApp: express.Express,
  distDir: string,
  version: string,
): void {
  expressApp.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next()
      return
    }
    let pathname = req.path || '/'
    try {
      pathname = decodeURIComponent(pathname)
    } catch {
      res.status(404).json(errorBody('NOT_FOUND', 'not found'))
      return
    }
    if (pathname === '/api' || pathname.startsWith('/api/') || pathname === '/ws') {
      next()
      return
    }
    if (!existsSync(distDir)) {
      if (pathname === '/' || pathname === '') {
        res.json({
          status: 'ok',
          version,
          message:
            'apps/web/dist not found. Run `pnpm run build` at the repo root, or use the Vite dev server on port 9888.',
        })
        return
      }
      res.status(404).json(errorBody('NOT_FOUND', 'not found'))
      return
    }
    const root = resolve(distDir)
    const candidate = resolve(root, `.${pathname}`)
    if (!isInside(root, candidate)) {
      res.status(404).json(errorBody('NOT_FOUND', 'not found'))
      return
    }
    try {
      if (pathname !== '/' && existsSync(candidate) && statSync(candidate).isFile()) {
        res.sendFile(candidate)
        return
      }
    } catch {
      // Fall through to the SPA entry point.
    }
    res.sendFile(join(root, 'index.html'))
  })
}

async function bootstrap(): Promise<void> {
  const context = initContext()
  const { config } = context

  const adapter = new ExpressAdapter()
  const app = await NestFactory.create<NestExpressApplication>(AppModule, adapter, {
    bodyParser: false,
    logger: ['error', 'warn', 'log'],
  })

  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = req.headers.origin
    if (origin && config.corsOrigins.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Access-Control-Allow-Methods', '*')
      res.setHeader('Access-Control-Allow-Headers', '*')
      res.setHeader('Vary', 'Origin')
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end()
      return
    }
    next()
  })
  app.use(express.json({ limit: '50mb' }))
  app.use(express.urlencoded({ extended: true, limit: '50mb' }))
  const expressApp = app.getHttpAdapter().getInstance() as express.Express
  // Register the static/SPA fallback before Nest mounts its routes and its
  // default 404 handler; it skips /api and /ws so API routes still resolve.
  installSpaFallback(expressApp, config.webDist, '0.1.0')
  app.useGlobalFilters(new ApiExceptionFilter())

  await app.init()

  const server = app.getHttpServer() as Server
  context.start(server)
  await app.listen(config.port, config.host)
  console.log(`[server] listening on http://${config.host}:${config.port}`)
  console.log(`[server] vault: ${config.vault}`)

  const shutdown = () => {
    void context
      .stop()
      .catch(() => undefined)
      .finally(() => {
        void app.close().finally(() => process.exit(0))
      })
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
}

void bootstrap().catch((error) => {
  console.error('[server] failed to start:', error)
  process.exit(1)
})
