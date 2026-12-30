import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  shell,
  type MenuItemConstructorOptions,
  type OpenDialogOptions,
} from 'electron'
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

interface NativeBridge {
  pickFolder?: () => Promise<{ cancelled: boolean; path?: string }>
  revealPath?: (target: string) => Promise<void> | void
}

interface RunningNotesServer {
  port: number
  host: string
  stop: () => Promise<void>
}

type StartNotesServer = (options: {
  port?: number
  host?: string
  nativeBridge?: NativeBridge
}) => Promise<RunningNotesServer>

const isSmokeTest = process.argv.includes('--smoke-test')
let mainWindow: BrowserWindow | null = null
let runningServer: RunningNotesServer | null = null
let quitting = false

try {
  const userData = process.env.NOTES_USER_DATA
    ? resolve(process.env.NOTES_USER_DATA)
    : join(app.getPath('appData'), 'local-notes')
  app.setPath('userData', userData)
} catch {
  // Keep Electron's default userData path if it cannot be overridden early.
}

function readStoredVaultPath(appDir: string): string | null {
  try {
    const data = JSON.parse(readFileSync(join(appDir, 'settings.json'), 'utf8')) as {
      vault_path?: unknown
    }
    if (typeof data.vault_path === 'string' && data.vault_path.trim()) {
      return data.vault_path
    }
  } catch {
    // No stored settings yet.
  }
  return null
}

function prepareEnvironment(): void {
  const appDir = process.env.NOTES_APP_DIR
    ? resolve(process.env.NOTES_APP_DIR)
    : join(app.getPath('userData'), 'data')
  mkdirSync(appDir, { recursive: true })
  process.env.NOTES_APP_DIR = appDir

  if (!process.env.NOTES_WEB_DIST) {
    process.env.NOTES_WEB_DIST = app.isPackaged
      ? join(process.resourcesPath, 'web')
      : resolve(__dirname, '..', '..', 'web', 'dist')
  }
  if (!process.env.NOTES_HOST) process.env.NOTES_HOST = '127.0.0.1'
  if (!process.env.NOTES_PORT) process.env.NOTES_PORT = '0'

  const fallbackVault = process.env.NOTES_DEFAULT_VAULT
    ? resolve(process.env.NOTES_DEFAULT_VAULT)
    : join(app.getPath('documents'), 'local-notes-vault')
  mkdirSync(fallbackVault, { recursive: true })
  if (!process.env.NOTES_DEFAULT_VAULT) process.env.NOTES_DEFAULT_VAULT = fallbackVault
  if (!process.env.NOTES_VAULT && !readStoredVaultPath(appDir)) {
    process.env.NOTES_VAULT = fallbackVault
  }
}

async function startServer(nativeBridge?: NativeBridge): Promise<RunningNotesServer> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const serverModule = require(join(__dirname, 'server.cjs')) as {
    startNotesServer?: StartNotesServer
  }
  if (typeof serverModule.startNotesServer !== 'function') {
    throw new Error('server.cjs 缺少 startNotesServer 导出')
  }
  const port = Number(process.env.NOTES_PORT ?? '0')
  return serverModule.startNotesServer({
    port: Number.isFinite(port) ? port : 0,
    host: process.env.NOTES_HOST || '127.0.0.1',
    nativeBridge,
  })
}

function createNativeBridge(getWindow: () => BrowserWindow | null): NativeBridge {
  return {
    async pickFolder() {
      const properties: OpenDialogOptions['properties'] = [
        'openDirectory',
        'createDirectory',
        'promptToCreate',
      ]
      const options: OpenDialogOptions = {
        title: '选择要打开或导入的文件夹',
        properties,
      }
      const owner = getWindow()
      const result = owner
        ? await dialog.showOpenDialog(owner, options)
        : await dialog.showOpenDialog(options)
      if (result.canceled || result.filePaths.length === 0) {
        return { cancelled: true }
      }
      return { cancelled: false, path: result.filePaths[0] }
    },
    async revealPath(target: string) {
      const stat = statSync(target)
      if (stat.isDirectory()) {
        const error = await shell.openPath(target)
        if (error) throw new Error(error)
        return
      }
      shell.showItemInFolder(target)
    },
  }
}

function setupMenu(): void {
  const template: MenuItemConstructorOptions[] = [
    {
      label: '文件',
      submenu: [{ role: 'quit', label: '退出' }],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新加载' },
        { role: 'toggleDevTools', label: '开发者工具' },
        { type: 'separator' },
        { role: 'resetZoom', label: '实际大小' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '全屏' },
      ],
    },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function resolveWindowIcon(): string | undefined {
  if (process.platform !== 'win32') return undefined
  const devIcon = resolve(__dirname, '..', 'resources', 'icon.ico')
  if (existsSync(devIcon)) return devIcon
  const packagedIcon = join(process.resourcesPath, 'icon.ico')
  return existsSync(packagedIcon) ? packagedIcon : undefined
}

function createMainWindow(port: number): BrowserWindow {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 680,
    show: false,
    title: '笺术',
    icon: resolveWindowIcon(),
    backgroundColor: '#eef4ff',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      backgroundThrottling: false,
    },
  })
  mainWindow = window
  const allowedOrigin = `http://127.0.0.1:${port}`

  window.once('ready-to-show', () => window.show())
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null
  })
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith(allowedOrigin)) return
    event.preventDefault()
    if (/^https?:/i.test(url)) void shell.openExternal(url)
  })
  window.webContents.on('did-fail-load', (_event, code, description, url) => {
    console.error('[desktop] page load failed:', code, description, url)
  })

  void window.loadURL(`${allowedOrigin}/`)
  return window
}

async function runSmokeTest(): Promise<void> {
  prepareEnvironment()
  let server: RunningNotesServer | null = null
  try {
    server = await startServer(createNativeBridge(() => null))
    const base = `http://127.0.0.1:${server.port}`
    const healthResponse = await fetch(`${base}/api/health`)
    const health = (await healthResponse.json()) as { status?: string }
    const rootResponse = await fetch(`${base}/`)
    const ok = healthResponse.ok && health.status === 'ok' && rootResponse.ok
    console.log(
      `[desktop-smoke] ${JSON.stringify({
        ok,
        port: server.port,
        electron: process.versions.electron,
        node: process.versions.node,
        health,
        rootStatus: rootResponse.status,
      })}`,
    )
    await server.stop()
    app.exit(ok ? 0 : 1)
  } catch (error) {
    if (server) await server.stop().catch(() => undefined)
    console.error('[desktop-smoke] failed:', error)
    app.exit(1)
  }
}

async function bootstrap(): Promise<void> {
  prepareEnvironment()
  app.setAppUserModelId('com.localnotes.desktop')
  setupMenu()
  try {
    runningServer = await startServer(createNativeBridge(() => mainWindow))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    dialog.showErrorBox('笺术启动失败', `本地服务启动失败：${message}`)
    app.quit()
    return
  }
  createMainWindow(runningServer.port)
}

async function main(): Promise<void> {
  if (!isSmokeTest && !app.requestSingleInstanceLock()) {
    app.quit()
    return
  }

  if (!isSmokeTest) {
    app.on('second-instance', () => {
      if (!mainWindow) return
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
    })
  }

  await app.whenReady()
  if (isSmokeTest) {
    await runSmokeTest()
    return
  }
  await bootstrap()
}

app.on('activate', () => {
  if (isSmokeTest) return
  if (BrowserWindow.getAllWindows().length === 0 && runningServer) {
    createMainWindow(runningServer.port)
  }
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', (event) => {
  if (quitting || !runningServer) return
  event.preventDefault()
  quitting = true
  const server = runningServer
  runningServer = null
  void server
    .stop()
    .catch(() => undefined)
    .finally(() => app.quit())
})

void main().catch((error) => {
  console.error('[desktop] failed to start:', error)
  if (!isSmokeTest) {
    dialog.showErrorBox(
      '笺术启动失败',
      error instanceof Error ? error.message : String(error),
    )
  }
  app.exit(1)
})
