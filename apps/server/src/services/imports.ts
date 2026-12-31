import { randomBytes, randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  closeSync,
  readSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  writeSync,
} from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import type { AppConfig } from '../config'
import { ApiError } from '../errors'
import type { IndexService, PathChange } from '../index/index.service'
import { getNativeBridge } from '../native-bridge'
import { isFlowName } from '../vault/flows'
import {
  canonicalAbsolutePath,
  isDirectoryPath,
  isInside,
  isMarkdownName,
} from '../vault/paths'
import { NOTE_ID_RE } from '../vault/notes'
import { atomicWriteText } from '../vault/writer'
import { splitFrontmatter } from '../vault/parser'
import { invalidateTreeCache } from '../vault/treeCache'

export const MAX_COPY_BYTES = 50 * 1024 * 1024
const LARGE_FILE_COUNT = 2000
const LARGE_TOTAL_BYTES = 10 * 1024 * 1024
const MAX_REFERENCE_SAMPLES = 200

interface WalkedFile {
  abs: string
  rel: string
  size: number
  isMarkdown: boolean
  isFlow: boolean
}

interface WalkResult {
  files: WalkedFile[]
  dirs: string[]
  skipped: string[]
  totalBytes: number
  markdownCount: number
  flowCount: number
  attachmentCount: number
  attachmentBytes: number
}

interface ReferenceIssue {
  source: string
  target: string
  reason: string
}

type CopyState =
  | 'pending'
  | 'copying'
  | 'finalizing'
  | 'indexing'
  | 'done'
  | 'failed'
  | 'cancelled'

interface CopyTask {
  taskId: string
  sourcePath: string
  targetName: string
  targetPath: string
  state: CopyState
  totalFiles: number
  copiedFiles: number
  totalBytes: number
  copiedBytes: number
  currentPath: string
  error: string | null
  warnings: string[]
  duplicateNoteIds: number
  cancelRequested: boolean
  moved: boolean
  createdAt: number
}

class CancelSignal extends Error {}

function ignoredNames(config: AppConfig): Set<string> {
  return new Set([...config.ignoreDirs, '.notes'])
}

function walkSource(root: string, config: AppConfig): WalkResult {
  const ignored = ignoredNames(config)
  const files: WalkedFile[] = []
  const dirs: string[] = []
  const skipped = new Set<string>()
  let totalBytes = 0
  let markdownCount = 0
  let flowCount = 0
  let attachmentCount = 0
  let attachmentBytes = 0

  const walk = (directory: string, relDir: string): void => {
    let entries
    try {
      entries = readdirSync(directory, { withFileTypes: true })
    } catch (error) {
      throw new ApiError(
        400,
        'READ_FAILED',
        `无法读取文件夹 ${relDir || root}：${error instanceof Error ? error.message : String(error)}`,
      )
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const abs = join(directory, entry.name)
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name
      if (entry.isDirectory()) {
        if (ignored.has(entry.name)) {
          skipped.add(entry.name)
          continue
        }
        dirs.push(rel)
        walk(abs, rel)
      } else if (entry.isFile()) {
        let size = 0
        try {
          size = Number(statSync(abs).size)
        } catch {
          size = 0
        }
        const isMarkdown = isMarkdownName(entry.name)
        const isFlow = isFlowName(entry.name)
        files.push({ abs, rel, size, isMarkdown, isFlow })
        totalBytes += size
        if (isMarkdown) markdownCount += 1
        else if (isFlow) flowCount += 1
        else {
          attachmentCount += 1
          attachmentBytes += size
        }
      }
    }
  }
  walk(root, '')
  return {
    files,
    dirs,
    skipped: [...skipped],
    totalBytes,
    markdownCount,
    flowCount,
    attachmentCount,
    attachmentBytes,
  }
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function extractReferences(content: string): string[] {
  const refs: string[] = []
  const push = (raw: string | undefined): void => {
    if (!raw) return
    const value = raw.trim().replace(/^<|>$/g, '').replace(/&amp;/g, '&').trim()
    if (!value || value.startsWith('#')) return
    refs.push(value)
  }
  let match: RegExpExecArray | null
  const inline = /!?\[[^\]]*\]\(\s*(?:<([^>]+)>|([^)\s]+))(?:\s+['"][^'"]*['"])?\s*\)/g
  while ((match = inline.exec(content)) !== null) push(match[1] || match[2])
  const definitions = /^[ \t]*\[[^\]]+\]:[ \t]*(?:<([^>]+)>|(\S+))/gm
  while ((match = definitions.exec(content)) !== null) push(match[1] || match[2])
  const html = /<[^>]+(?:src|href|poster)\s*=\s*["']([^"']+)["'][^>]*>/gi
  while ((match = html.exec(content)) !== null) push(match[1])
  return refs
}

function analyzeReferences(root: string, walk: WalkResult): {
  insideAttachments: number
  outsideReferences: ReferenceIssue[]
  missingReferences: ReferenceIssue[]
  outsideCount: number
  missingCount: number
} {
  let insideAttachments = 0
  const outside: ReferenceIssue[] = []
  const missing: ReferenceIssue[] = []
  const seen = new Set<string>()
  let outsideCount = 0
  let missingCount = 0

  for (const file of walk.files) {
    if (!file.isMarkdown) continue
    let content: string
    try {
      content = readFileSync(file.abs, 'utf8')
    } catch {
      continue
    }
    for (const rawRef of extractReferences(content)) {
      let raw = rawRef
      if (/^(?:https?:|data:|mailto:|tel:|javascript:|blob:|\/\/)/i.test(raw)) continue
      if (raw.startsWith('file://')) {
        try {
          raw = fileURLToPath(raw)
        } catch {
          continue
        }
      }
      const hashIndex = raw.indexOf('#')
      if (hashIndex >= 0) raw = raw.slice(0, hashIndex)
      raw = safeDecode(raw.trim())
      if (!raw) continue
      if (/^(?:https?:|data:|mailto:|tel:|javascript:|blob:|\/\/)/i.test(raw)) continue
      if (/\.(?:md|markdown)$/i.test(raw)) continue

      let target: string
      if (isAbsolute(raw) || /^[A-Za-z]:[\\/]/.test(raw)) {
        target = resolve(raw)
      } else {
        target = resolve(dirname(file.abs), raw)
      }
      const key = `${file.rel}\u0000${raw}`
      if (seen.has(key)) continue
      seen.add(key)

      if (isInside(root, target)) {
        let isFile = false
        let isSymlink = false
        try {
          const stat = lstatSync(target)
          isSymlink = stat.isSymbolicLink()
          isFile = stat.isFile()
        } catch {
          isFile = false
        }
        if (isSymlink) {
          missingCount += 1
          if (missing.length < MAX_REFERENCE_SAMPLES) {
            missing.push({
              source: file.rel,
              target: raw,
              reason: '符号链接文件不会被复制',
            })
          }
        } else if (isFile) {
          insideAttachments += 1
        } else {
          missingCount += 1
          if (missing.length < MAX_REFERENCE_SAMPLES) {
            missing.push({
              source: file.rel,
              target: raw,
              reason: '所选文件夹内不存在',
            })
          }
        }
      } else {
        let isDir = false
        try {
          isDir = statSync(target).isDirectory()
        } catch {
          isDir = false
        }
        if (isDir) continue
        outsideCount += 1
        if (outside.length < MAX_REFERENCE_SAMPLES) {
          outside.push({
            source: file.rel,
            target: raw,
            reason: '位于所选文件夹之外',
          })
        }
      }
    }
  }
  return {
    insideAttachments,
    outsideReferences: outside,
    missingReferences: missing,
    outsideCount,
    missingCount,
  }
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${bytes} B`
}

function resolveSourceDir(rawPath: unknown): string {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    throw new ApiError(400, 'INVALID_PATH', 'path is required')
  }
  let root: string
  try {
    root = canonicalAbsolutePath(rawPath)
  } catch (error) {
    throw new ApiError(400, 'INVALID_PATH', error instanceof Error ? error.message : String(error))
  }
  if (!existsSync(root)) throw new ApiError(404, 'PATH_NOT_FOUND', `文件夹不存在：${rawPath}`)
  if (!isDirectoryPath(root)) {
    throw new ApiError(400, 'BAD_REQUEST', `不是文件夹：${rawPath}`)
  }
  return root
}

function hasInvalidNameChars(value: string): boolean {
  for (const char of value) {
    const code = char.charCodeAt(0)
    if (code < 32 || '<>:"/\\|?*'.includes(char)) return true
  }
  return false
}

function validateTargetName(raw: unknown, fallback: string): string {
  const value = (typeof raw === 'string' && raw.trim() ? raw : fallback).trim()
  if (!value || value === '.' || value === '..') {
    throw new ApiError(400, 'INVALID_TARGET_NAME', '目标名称无效')
  }
  if (hasInvalidNameChars(value) || value.endsWith('.') || value !== value.trim()) {
    throw new ApiError(400, 'INVALID_TARGET_NAME', '目标名称包含非法字符')
  }
  if (['.notes', '.git', 'node_modules', 'assets'].includes(value.toLowerCase())) {
    throw new ApiError(400, 'INVALID_TARGET_NAME', '目标名称无效')
  }
  return value
}

function replaceNoteIdInContent(content: string, newId: string): string {
  const match = content.match(
    /^(\uFEFF?---[ \t]*\r?\n)([\s\S]*?)(\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$))/,
  )
  if (!match) return content
  const [, open, yamlBlock, close] = match
  const body = content.slice(match[0].length)
  try {
    const parsed = parseYaml(yamlBlock)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const updated = { ...(parsed as Record<string, unknown>), note_id: newId }
      const dumped = stringifyYaml(updated, { lineWidth: 0 }).trimEnd()
      return `${open}${dumped}${close}${body}`
    }
  } catch {
    // Fall back to a line-based replacement below.
  }
  const replaced = yamlBlock.replace(
    /^([ \t]*["']?note_id["']?[ \t]*:[ \t]*)(["']?)[^\r\n]*?\2[ \t]*$/m,
    (_line, prefix: string) => `${prefix}${newId}`,
  )
  if (replaced === yamlBlock) return content
  return `${open}${replaced}${close}${body}`
}

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolvePromise) => setImmediate(resolvePromise))
}

/**
 * Read note IDs straight from Vault Markdown files. This intentionally does
 * not rely on the SQLite index, which may still be scanning (or disabled).
 */
async function collectExistingNoteIds(vault: string, ignored: Set<string>): Promise<Set<string>> {
  const ids = new Set<string>()
  const walk = async (directory: string): Promise<void> => {
    let entries
    try {
      entries = await readdir(directory, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue
      const abs = join(directory, entry.name)
      if (entry.isDirectory()) {
        if (ignored.has(entry.name) || entry.name === 'assets') continue
        await walk(abs)
      } else if (entry.isFile() && isMarkdownName(entry.name)) {
        try {
          const text = await readFile(abs, 'utf8')
          const { metadata } = splitFrontmatter(text)
          const raw = metadata.note_id
          if (raw !== undefined && raw !== null) {
            const value = String(raw).trim()
            if (NOTE_ID_RE.test(value)) ids.add(value)
          }
        } catch {
          // Ignore unreadable files.
        }
      }
    }
  }
  await walk(vault)
  return ids
}

function runExecutable(file: string, args: string[], timeout = 300_000): Promise<string> {
  return new Promise((resolvePromise, reject) => {
    execFile(
      file,
      args,
      { timeout, maxBuffer: 1024 * 1024, windowsHide: true, encoding: 'utf8' },
      (error, stdout, stderr) => {
        if (error) {
          reject(
            Object.assign(new Error(stderr?.trim() || error.message), {
              code: (error as NodeJS.ErrnoException).code,
              killed: error.killed,
            }),
          )
          return
        }
        resolvePromise(stdout ?? '')
      },
    )
  })
}

export class ImportsService {
  private readonly config: AppConfig
  private readonly indexService: IndexService
  private readonly onChanged?: (changes: PathChange[]) => void
  private readonly tasks = new Map<string, CopyTask>()

  constructor(
    config: AppConfig,
    indexService: IndexService,
    onChanged?: (changes: PathChange[]) => void,
  ) {
    this.config = config
    this.indexService = indexService
    this.onChanged = onChanged
  }

  async pickFolder(): Promise<{ cancelled: boolean; path?: string }> {
    const bridge = getNativeBridge()
    if (bridge?.pickFolder) {
      return bridge.pickFolder()
    }
    if (process.platform === 'win32') {
      return this.pickFolderWindows()
    }
    if (process.platform === 'darwin') {
      return this.pickFolderMac()
    }
    return this.pickFolderLinux()
  }

  private unavailable(): never {
    throw new ApiError(501, 'PICKER_UNAVAILABLE', '当前环境无法打开系统文件夹选择器')
  }

  private normalizePickedFolder(selected: string): { cancelled: boolean; path?: string } {
    let canonical: string
    try {
      canonical = canonicalAbsolutePath(selected)
    } catch {
      canonical = selected
    }
    if (!isDirectoryPath(canonical)) this.unavailable()
    return { cancelled: false, path: canonical }
  }

  private async pickFolderWindows(): Promise<{ cancelled: boolean; path?: string }> {
    const initialFolder = this.config.vault.replace(/'/g, "''")
    const csharp = `using System;
using System.Runtime.InteropServices;

public static class LocalNotesFolderPicker {
  [ComImport, Guid("DC1C5A9C-E88A-4dde-A5A1-60F82A20AEF7")]
  private class FileOpenDialogComObject {}

  [ComImport, Guid("d57c7288-d4ad-4768-be02-9d969532d960"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IFileOpenDialog {
    [PreserveSig] int Show(IntPtr parent);
    void SetFileTypes(uint cFileTypes, IntPtr rgFilterSpec);
    void SetFileTypeIndex(uint iFileType);
    void GetFileTypeIndex(out uint piFileType);
    void Advise(IntPtr pfde, out uint pdwCookie);
    void Unadvise(uint dwCookie);
    void SetOptions(uint fos);
    void GetOptions(out uint pfos);
    void SetDefaultFolder(IShellItem psi);
    void SetFolder(IShellItem psi);
    void GetFolder(out IShellItem ppsi);
    void GetCurrentSelection(out IShellItem ppsi);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string pszName);
    void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string pszName);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string pszTitle);
    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string pszText);
    void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string pszLabel);
    void GetResult(out IShellItem ppsi);
    void AddPlace(IShellItem psi, int fdap);
    void SetDefaultExtension([MarshalAs(UnmanagedType.LPWStr)] string pszDefaultExtension);
    void Close(int hr);
    void SetClientGuid(ref Guid guid);
    void ClearClientData();
    void SetFilter(IntPtr pFilter);
  }

  [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  private interface IShellItem {
    void BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
    void GetParent(out IShellItem ppsi);
    void GetDisplayName(uint sigdnName, out IntPtr ppszName);
    void GetAttributes(uint sfgaoMask, out uint psfgaoAttribs);
    void Compare(IShellItem psi, uint hint, out int piOrder);
  }

  [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
  private static extern int SHCreateItemFromParsingName(string pszPath, IntPtr pbc, ref Guid riid, out IShellItem ppv);

  [DllImport("user32.dll")]
  private static extern IntPtr GetForegroundWindow();

  [DllImport("user32.dll")]
  private static extern bool SetForegroundWindow(IntPtr hWnd);

  public static string Pick(string title, string initialFolder) {
    try {
      var dialog = (IFileOpenDialog)new FileOpenDialogComObject();
      uint options;
      dialog.GetOptions(out options);
      dialog.SetOptions(options | 0x00000020u | 0x00000040u | 0x00000800u | 0x00000008u);
      dialog.SetTitle(title);
      dialog.SetOkButtonLabel("选择此文件夹");
      if (!string.IsNullOrEmpty(initialFolder)) {
        var iid = new Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE");
        IShellItem folder;
        if (SHCreateItemFromParsingName(initialFolder, IntPtr.Zero, ref iid, out folder) == 0) {
          dialog.SetFolder(folder);
          Marshal.ReleaseComObject(folder);
        }
      }
      IntPtr owner = GetForegroundWindow();
      if (owner != IntPtr.Zero) SetForegroundWindow(owner);
      int hr = dialog.Show(owner);
      if (hr == unchecked((int)0x800704C7)) {
        Marshal.ReleaseComObject(dialog);
        return "__CANCELLED__";
      }
      if (hr != 0) {
        Marshal.ReleaseComObject(dialog);
        return "__ERROR__";
      }
      IShellItem result;
      dialog.GetResult(out result);
      IntPtr namePtr;
      result.GetDisplayName(0x80058000u, out namePtr);
      string path = namePtr == IntPtr.Zero ? "" : (Marshal.PtrToStringUni(namePtr) ?? "");
      if (namePtr != IntPtr.Zero) Marshal.FreeCoTaskMem(namePtr);
      Marshal.ReleaseComObject(result);
      Marshal.ReleaseComObject(dialog);
      return path;
    } catch {
      return "__ERROR__";
    }
  }
}`

    const modernScript = [
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
      "Add-Type -TypeDefinition @'",
      csharp,
      "'@",
      `$result = [LocalNotesFolderPicker]::Pick('选择文件夹', '${initialFolder}')`,
      '[Console]::Out.Write($result)',
    ].join('\n')

    const scriptPath = join(tmpdir(), `local-notes-picker-${randomUUID()}.ps1`)
    try {
      // Windows PowerShell 5.1 needs a UTF-8 BOM to parse Chinese literals.
      writeFileSync(scriptPath, `\uFEFF${modernScript}`, 'utf8')
      const output = await runExecutable('powershell.exe', [
        '-NoProfile',
        '-STA',
        '-WindowStyle',
        'Hidden',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        scriptPath,
      ])
      const selected = output.trim()
      if (selected === '__CANCELLED__') return { cancelled: true }
      if (selected && selected !== '__ERROR__') return this.normalizePickedFolder(selected)
    } catch (error) {
      const err = error as NodeJS.ErrnoException & { killed?: boolean }
      if (err.killed) this.unavailable()
      // Fall back to the legacy dialog if the modern picker fails to load.
    } finally {
      try {
        rmSync(scriptPath, { force: true })
      } catch {
        // Best-effort cleanup of the temporary picker script.
      }
    }

    const script = [
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
      'Add-Type -AssemblyName System.Windows.Forms',
      'Add-Type -AssemblyName System.Drawing',
      '$owner = New-Object System.Windows.Forms.Form',
      '$owner.TopMost = $true',
      '$owner.ShowInTaskbar = $false',
      "$owner.StartPosition = 'CenterScreen'",
      '$owner.Size = New-Object System.Drawing.Size(1, 1)',
      '$owner.Opacity = 0',
      '$owner.Show()',
      '$dialog = New-Object System.Windows.Forms.FolderBrowserDialog',
      "$dialog.Description = '选择要打开或导入的文件夹'",
      '$dialog.ShowNewFolderButton = $true',
      '$result = $dialog.ShowDialog($owner)',
      '$owner.Close()',
      'if ($result -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($dialog.SelectedPath) } else { [Console]::Out.Write("__CANCELLED__") }',
    ].join('; ')
    let output: string
    try {
      output = await runExecutable('powershell.exe', [
        '-NoProfile',
        '-STA',
        '-WindowStyle',
        'Hidden',
        '-Command',
        script,
      ])
    } catch (error) {
      const err = error as NodeJS.ErrnoException & { killed?: boolean }
      if (err.killed) this.unavailable()
      // PowerShell may return a non-zero code when no interactive desktop exists.
      this.unavailable()
    }
    const selected = output.trim()
    if (selected === '__CANCELLED__') return { cancelled: true }
    if (selected === '') this.unavailable()
    return this.normalizePickedFolder(selected)
  }

  private async pickFolderMac(): Promise<{ cancelled: boolean; path?: string }> {
    try {
      const out = await runExecutable('osascript', [
        '-e',
        'tell application "System Events" to activate',
        '-e',
        'POSIX path of (choose folder with prompt "选择要打开或导入的文件夹")',
      ])
      const path = out.trim()
      if (!path) return { cancelled: true }
      return { cancelled: false, path: resolve(path) }
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      if (/canceled|cancelled|-128/i.test(message)) return { cancelled: true }
      this.unavailable()
    }
  }

  private async pickFolderLinux(): Promise<{ cancelled: boolean; path?: string }> {
    const candidates: Array<[string, string[]]> = [
      ['zenity', ['--file-selection', '--directory', '--title=选择要打开或导入的文件夹']],
      ['kdialog', ['--getexistingdirectory', this.config.vault]],
    ]
    for (const [bin, args] of candidates) {
      try {
        const out = await runExecutable(bin, args)
        const path = out.trim()
        if (!path) return { cancelled: true }
        return { cancelled: false, path: resolve(path) }
      } catch (error) {
        const err = error as NodeJS.ErrnoException
        if (err.code === 'ENOENT') continue
        const message = err.message || ''
        if (String(err.code) === '1' || /cancel|-128/i.test(message)) {
          return { cancelled: true }
        }
        continue
      }
    }
    this.unavailable()
  }

  inspect(rawPath: unknown): Record<string, unknown> {
    const root = resolveSourceDir(rawPath)
    const walk = walkSource(root, this.config)
    const analysis = analyzeReferences(root, walk)
    const copyBlocked =
      walk.totalBytes > MAX_COPY_BYTES
        ? {
            reason: 'size_limit',
            message: '文件夹总大小超过 50MB，不支持拷贝到库中，可使用直接引用',
          }
        : null
    const warnings: string[] = []
    if (analysis.outsideCount > 0) {
      warnings.push(
        `检测到 ${analysis.outsideCount} 个附件引用位于所选文件夹之外，复制后可能无法在库中访问`,
      )
    }
    if (analysis.missingCount > 0) {
      warnings.push(
        `检测到 ${analysis.missingCount} 个附件引用在所选文件夹内不存在，复制后将缺失`,
      )
    }
    if (walk.files.length > LARGE_FILE_COUNT) {
      warnings.push(
        `文件夹包含 ${walk.files.length} 个文件（约 ${formatSize(walk.totalBytes)}），复制可能需要较长时间`,
      )
    } else if (walk.totalBytes > LARGE_TOTAL_BYTES) {
      warnings.push(
        `文件夹约 ${formatSize(walk.totalBytes)}，复制可能需要较长时间，请保持页面打开`,
      )
    }
    return {
      path: root,
      name: basename(root),
      exists: true,
      totalFiles: walk.files.length,
      markdownCount: walk.markdownCount,
      flowCount: walk.flowCount,
      attachmentCount: walk.attachmentCount,
      attachmentBytes: walk.attachmentBytes,
      totalBytes: walk.totalBytes,
      skipped: walk.skipped,
      referenceAnalysis: {
        insideAttachments: analysis.insideAttachments,
        outsideReferences: analysis.outsideReferences,
        missingReferences: analysis.missingReferences,
        outsideCount: analysis.outsideCount,
        missingCount: analysis.missingCount,
      },
      warnings,
      copyBlocked,
    }
  }

  startCopy(body: Record<string, unknown>): { taskId: string } {
    const source = resolveSourceDir(body.path)
    const targetName = validateTargetName(body.target_name, basename(source))
    const vaultResolved = resolve(this.config.vault)
    if (isInside(vaultResolved, source) || isInside(source, vaultResolved)) {
      throw new ApiError(
        400,
        'INVALID_SOURCE',
        '不能拷贝当前 Vault 内部或包含当前 Vault 的文件夹',
      )
    }
    const targetPath = join(vaultResolved, targetName)
    if (existsSync(targetPath)) {
      throw new ApiError(409, 'TARGET_EXISTS', `目标目录已存在：${targetName}`)
    }
    const walk = walkSource(source, this.config)
    if (walk.totalBytes > MAX_COPY_BYTES) {
      throw new ApiError(
        400,
        'SIZE_LIMIT_EXCEEDED',
        '文件夹总大小超过 50MB，不支持拷贝到库中，可使用直接引用',
      )
    }

    const taskId = `copy-${randomBytes(4).toString('hex')}`
    const task: CopyTask = {
      taskId,
      sourcePath: source,
      targetName,
      targetPath,
      state: 'pending',
      totalFiles: walk.files.length,
      copiedFiles: 0,
      totalBytes: walk.totalBytes,
      copiedBytes: 0,
      currentPath: '',
      error: null,
      warnings: [],
      duplicateNoteIds: 0,
      cancelRequested: false,
      moved: false,
      createdAt: Date.now(),
    }
    this.tasks.set(taskId, task)
    this.pruneTasks()
    void this.runCopy(task, walk)
    return { taskId }
  }

  private pruneTasks(): void {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000
    for (const [id, task] of this.tasks) {
      if (
        ['done', 'failed', 'cancelled'].includes(task.state) &&
        task.createdAt < cutoff
      ) {
        this.tasks.delete(id)
      }
    }
  }

  private snapshot(task: CopyTask): Record<string, unknown> {
    const percent =
      task.totalBytes > 0
        ? Math.min(100, Math.round((task.copiedBytes / task.totalBytes) * 1000) / 10)
        : task.state === 'done'
          ? 100
          : 0
    return {
      taskId: task.taskId,
      state: task.state,
      totalFiles: task.totalFiles,
      copiedFiles: task.copiedFiles,
      totalBytes: task.totalBytes,
      copiedBytes: task.copiedBytes,
      currentPath: task.currentPath,
      error: task.error,
      targetName: task.targetName,
      targetPath: task.targetPath,
      warnings: task.warnings,
      duplicateNoteIds: task.duplicateNoteIds,
      percent,
    }
  }

  status(taskId: string): Record<string, unknown> {
    const task = this.tasks.get(taskId)
    if (!task) throw new ApiError(404, 'TASK_NOT_FOUND', `copy task not found: ${taskId}`)
    return this.snapshot(task)
  }

  cancel(taskId: string): Record<string, unknown> {
    const task = this.tasks.get(taskId)
    if (!task) throw new ApiError(404, 'TASK_NOT_FOUND', `copy task not found: ${taskId}`)
    if (['done', 'failed', 'cancelled'].includes(task.state)) {
      return this.snapshot(task)
    }
    if (task.moved) {
      throw new ApiError(409, 'CANCEL_TOO_LATE', '复制已进入收尾阶段，无法取消')
    }
    task.cancelRequested = true
    return this.snapshot(task)
  }

  private checkCancelled(task: CopyTask): void {
    if (task.cancelRequested) throw new CancelSignal('cancelled')
  }

  private async copyOneFile(task: CopyTask, source: string, destination: string, size: number): Promise<void> {
    mkdirSync(dirname(destination), { recursive: true })
    if (size <= 1024 * 1024) {
      this.checkCancelled(task)
      copyFileSync(source, destination)
      task.copiedBytes += size
      return
    }
    let srcFd: number | null = null
    let dstFd: number | null = null
    try {
      srcFd = openSync(source, 'r')
      dstFd = openSync(destination, 'w')
      const buffer = Buffer.allocUnsafe(512 * 1024)
      while (true) {
        this.checkCancelled(task)
        const bytesRead = readSync(srcFd, buffer, 0, buffer.length, null)
        if (bytesRead <= 0) break
        let written = 0
        while (written < bytesRead) {
          this.checkCancelled(task)
          const result = writeSync(dstFd, buffer, written, bytesRead - written)
          written += result
        }
        task.copiedBytes += bytesRead
        await yieldToEventLoop()
      }
    } finally {
      if (srcFd !== null) {
        try {
          closeSync(srcFd)
        } catch {
          // Ignore close errors during cleanup.
        }
      }
      if (dstFd !== null) {
        try {
          closeSync(dstFd)
        } catch {
          // Ignore close errors during cleanup.
        }
      }
    }
  }

  private async runCopy(task: CopyTask, walk: WalkResult): Promise<void> {
    const tempDir = join(this.config.vault, '.notes', 'import-tmp', task.taskId)
    try {
      rmSync(tempDir, { recursive: true, force: true })
      mkdirSync(tempDir, { recursive: true })
      task.state = 'copying'
      for (const dir of walk.dirs) {
        this.checkCancelled(task)
        mkdirSync(join(tempDir, ...dir.split('/')), { recursive: true })
      }
      let sinceYield = 0
      let lastYieldAt = Date.now()
      for (const file of walk.files) {
        this.checkCancelled(task)
        task.currentPath = file.rel
        const destination = join(tempDir, ...file.rel.split('/'))
        await this.copyOneFile(task, file.abs, destination, file.size)
        task.copiedFiles += 1
        sinceYield += 1
        if (sinceYield >= 25 || Date.now() - lastYieldAt >= 8) {
          await yieldToEventLoop()
          sinceYield = 0
          lastYieldAt = Date.now()
        }
      }
      this.checkCancelled(task)
      task.currentPath = ''
      task.state = 'finalizing'

      const duplicates = await this.fixDuplicateNoteIds(walk, tempDir)
      task.duplicateNoteIds = duplicates
      this.checkCancelled(task)

      mkdirSync(dirname(task.targetPath), { recursive: true })
      if (existsSync(task.targetPath)) {
        throw new Error(`目标目录已存在：${task.targetName}`)
      }
      renameSync(tempDir, task.targetPath)
      invalidateTreeCache()
      task.moved = true

      task.state = 'indexing'
      const copiedMarkdown = walk.files
        .filter((file) => file.isMarkdown)
        .map((file) => join(task.targetPath, ...file.rel.split('/')))
      const changes = await this.indexService.indexPaths(copiedMarkdown)
      if (this.onChanged) {
        try {
          this.onChanged(changes)
        } catch {
          // Broadcast failures should not fail the copy.
        }
      }
      task.state = 'done'
      task.currentPath = ''
    } catch (error) {
      if (!task.moved) {
        try {
          rmSync(tempDir, { recursive: true, force: true })
        } catch {
          // Best-effort cleanup.
        }
      }
      task.currentPath = ''
      if (error instanceof CancelSignal) {
        task.state = 'cancelled'
        task.error = null
      } else {
        task.state = 'failed'
        task.error = error instanceof Error ? error.message : String(error)
      }
    } finally {
      try {
        rmSync(tempDir, { recursive: true, force: true })
      } catch {
        // Ignore missing temp directories.
      }
      const tempRoot = join(this.config.vault, '.notes', 'import-tmp')
      try {
        if (existsSync(tempRoot) && readdirSync(tempRoot).length === 0) {
          rmSync(tempRoot, { recursive: true, force: true })
        }
      } catch {
        // Ignore cleanup errors.
      }
    }
  }

  private async fixDuplicateNoteIds(walk: WalkResult, tempDir: string): Promise<number> {
    const existing = await collectExistingNoteIds(
      resolve(this.config.vault),
      new Set([...this.config.ignoreDirs, '.notes']),
    )
    const seen = new Set<string>()
    let replacements = 0
    for (const file of walk.files) {
      if (!file.isMarkdown) continue
      const target = join(tempDir, ...file.rel.split('/'))
      let content: string
      try {
        content = readFileSync(target, 'utf8')
      } catch {
        continue
      }
      const { metadata } = splitFrontmatter(content)
      const rawId = metadata.note_id
      if (rawId === undefined || rawId === null) continue
      const noteId = String(rawId).trim()
      if (!NOTE_ID_RE.test(noteId)) continue
      if (existing.has(noteId) || seen.has(noteId)) {
        let newId = randomUUID()
        while (existing.has(newId) || seen.has(newId)) newId = randomUUID()
        const updated = replaceNoteIdInContent(content, newId)
        if (updated !== content) {
          atomicWriteText(target, updated)
          seen.add(newId)
          replacements += 1
        } else {
          seen.add(noteId)
        }
      } else {
        seen.add(noteId)
      }
    }
    return replacements
  }
}
