import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs'
import { openAsBlob } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const desktopDir = join(repoRoot, 'apps', 'desktop')
const releaseDir = join(desktopDir, 'release')
const args = new Set(process.argv.slice(2))
const skipBuild = args.has('--skip-build')
const publish = args.has('--publish') || args.has('--gitee')
const publishGithub = args.has('--publish-github') || args.has('--github')

function fail(message) {
  console.error(`[release] ${message}`)
  process.exit(1)
}

function run(commandLine) {
  console.log(`[release] ${commandLine}`)
  const result = spawnSync(commandLine, {
    cwd: repoRoot,
    stdio: 'inherit',
    shell: true,
  })
  if (result.status !== 0) {
    fail(`命令执行失败：${commandLine}`)
  }
}

function readDesktopVersion() {
  const pkg = JSON.parse(readFileSync(join(desktopDir, 'package.json'), 'utf8'))
  if (typeof pkg.version !== 'string' || !pkg.version) {
    fail('无法读取 apps/desktop/package.json 的 version')
  }
  return pkg.version
}

function listSourceFiles() {
  const result = spawnSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: repoRoot, encoding: 'buffer' },
  )
  if (result.status !== 0) fail('无法读取源码文件列表')
  const entries = result.stdout.toString('utf8').split('\0')
  return entries.filter((entry) => {
    if (!entry) return false
    if (entry.startsWith('apps/desktop/release/')) return false
    const fullPath = join(repoRoot, entry)
    if (!existsSync(fullPath)) return false
    try {
      return statSync(fullPath).isFile()
    } catch {
      return false
    }
  })
}

function quotePowerShell(value) {
  return `'${value.replace(/'/g, "''")}'`
}

function createSourceZip(version) {
  const folderName = `local-notes-${version}-source`
  const stagingRoot = join(releaseDir, '.source-staging')
  const stagingFolder = join(stagingRoot, folderName)
  const zipPath = join(releaseDir, `${folderName}.zip`)
  rmSync(stagingRoot, { recursive: true, force: true })
  mkdirSync(stagingFolder, { recursive: true })
  try {
    const files = listSourceFiles()
    for (const relativePath of files) {
      const source = join(repoRoot, relativePath)
      const destination = join(stagingFolder, relativePath)
      mkdirSync(dirname(destination), { recursive: true })
      copyFileSync(source, destination)
    }
    if (existsSync(zipPath)) rmSync(zipPath, { force: true })
    if (process.platform === 'win32') {
      const command = [
        'Add-Type -AssemblyName System.IO.Compression.FileSystem;',
        `[System.IO.Compression.ZipFile]::CreateFromDirectory(${quotePowerShell(stagingFolder)}, ${quotePowerShell(zipPath)}, [System.IO.Compression.CompressionLevel]::Optimal, $true)`,
      ].join(' ')
      const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
        stdio: 'inherit',
      })
      if (result.status !== 0) fail('创建源码 zip 失败')
    } else {
      const result = spawnSync('zip', ['-qr', zipPath, folderName], {
        cwd: stagingRoot,
        stdio: 'inherit',
      })
      if (result.status !== 0) fail('创建源码 zip 失败')
    }
    return zipPath
  } finally {
    rmSync(stagingRoot, { recursive: true, force: true })
  }
}

function readRemoteUrl(remoteName) {
  const result = spawnSync('git', ['remote', 'get-url', remoteName], {
    cwd: repoRoot,
    encoding: 'utf8',
  })
  if (result.status !== 0) return ''
  return result.stdout.trim()
}

function parseGiteeRepo() {
  const remote = readRemoteUrl('origin')
  if (!remote) fail('无法读取 origin 地址')
  const match = remote.match(/gitee\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?$/)
  if (!match) fail(`origin 不是 Gitee 仓库：${remote}`)
  return { owner: match[1], repo: match[2] }
}

function parseGithubRepo() {
  const remote = readRemoteUrl('github') || readRemoteUrl('origin')
  if (!remote) fail('无法读取 GitHub remote 地址')
  const match = remote.match(/github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?$/)
  if (!match) fail(`remote 不是 GitHub 仓库：${remote}`)
  return { owner: match[1], repo: match[2] }
}

async function publishToGitee(version, assets) {
  const token = process.env.GITEE_TOKEN || process.env.GITEE_ACCESS_TOKEN
  if (!token) {
    fail('缺少 GITEE_TOKEN（或 GITEE_ACCESS_TOKEN）环境变量，无法上传到 Gitee Release')
  }
  const { owner, repo } = parseGiteeRepo()
  const apiBase = `https://gitee.com/api/v5/repos/${owner}/${repo}`
  const tagName = `v${version}`
  const withToken = (url) => {
    const separator = url.includes('?') ? '&' : '?'
    return `${url}${separator}access_token=${encodeURIComponent(token)}`
  }
  async function readJson(response, label) {
    const text = await response.text()
    if (!response.ok) {
      fail(`${label}失败（HTTP ${response.status}）：${text.slice(0, 500)}`)
    }
    try {
      return JSON.parse(text)
    } catch {
      return null
    }
  }

  const listResponse = await fetch(withToken(`${apiBase}/releases?per_page=100`))
  const releases = await readJson(listResponse, '读取 Gitee Release 列表')
  let release = Array.isArray(releases)
    ? releases.find((item) => item && item.tag_name === tagName)
    : null

  if (!release) {
    const body = [
      `知笺 v${version}`,
      '',
      'Windows 10/11 x64 桌面安装包。',
      '源码压缩包见附件。',
      '卸载应用不会删除本地 Vault 文档目录。',
    ].join('\n')
    const createResponse = await fetch(withToken(`${apiBase}/releases`), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tag_name: tagName,
        target_commitish: 'master',
        name: `知笺 v${version}`,
        body,
        prerelease: false,
        draft: false,
      }),
    })
    release = await readJson(createResponse, '创建 Gitee Release')
  }
  if (!release || !release.id) fail('Gitee Release 创建成功但未返回 id')

  const uploaded = []
  for (const assetPath of assets) {
    if (!existsSync(assetPath)) fail(`待上传文件不存在：${assetPath}`)
    const blob = await openAsBlob(assetPath, { type: 'application/octet-stream' })
    const form = new FormData()
    form.append('file', blob, basename(assetPath))
    const uploadResponse = await fetch(
      withToken(`${apiBase}/releases/${release.id}/attach_files`),
      { method: 'POST', body: form },
    )
    const uploadedAsset = await readJson(
      uploadResponse,
      `上传 ${basename(assetPath)} 到 Gitee Release`,
    )
    uploaded.push({
      name: basename(assetPath),
      url:
        uploadedAsset?.browser_download_url ||
        uploadedAsset?.download_url ||
        uploadedAsset?.url ||
        '',
    })
  }
  console.log(`[release] Gitee Release 已更新：https://gitee.com/${owner}/${repo}/releases/tag/${tagName}`)
  for (const asset of uploaded) {
    if (asset.url) console.log(`[release] ${asset.name}: ${asset.url}`)
  }
}

async function publishToGithub(version, assets) {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN
  if (!token) {
    fail('缺少 GITHUB_TOKEN（或 GH_TOKEN）环境变量，无法上传到 GitHub Release')
  }
  const { owner, repo } = parseGithubRepo()
  const apiBase = `https://api.github.com/repos/${owner}/${repo}`
  const uploadBase = `https://uploads.github.com/repos/${owner}/${repo}`
  const tagName = `v${version}`
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'local-notes-release',
  }
  async function readJson(response, label) {
    const text = await response.text()
    if (!response.ok) {
      fail(`${label}失败（HTTP ${response.status}）：${text.slice(0, 500)}`)
    }
    try {
      return JSON.parse(text)
    } catch {
      return null
    }
  }

  let release = null
  const existingResponse = await fetch(`${apiBase}/releases/tags/${encodeURIComponent(tagName)}`, {
    headers,
  })
  if (existingResponse.ok) {
    release = await existingResponse.json()
  } else if (existingResponse.status !== 404) {
    await readJson(existingResponse, '读取 GitHub Release')
  }

  if (!release) {
    const body = [
      `知笺 v${version}`,
      '',
      'Windows 10/11 x64 桌面安装包。',
      '源码压缩包见附件。',
      '卸载应用不会删除本地 Vault 文档目录。',
    ].join('\n')
    const createResponse = await fetch(`${apiBase}/releases`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tag_name: tagName,
        target_commitish: 'master',
        name: `知笺 v${version}`,
        body,
        prerelease: false,
        draft: false,
      }),
    })
    release = await readJson(createResponse, '创建 GitHub Release')
  }
  if (!release || !release.id) fail('GitHub Release 创建成功但未返回 id')

  const existingAssets = Array.isArray(release.assets) ? release.assets : []
  const uploaded = []
  for (const assetPath of assets) {
    if (!existsSync(assetPath)) fail(`待上传文件不存在：${assetPath}`)
    const name = basename(assetPath)
    const already = existingAssets.find((asset) => asset && asset.name === name)
    if (already) {
      console.log(`[release] GitHub 已存在附件，跳过：${name}`)
      uploaded.push({ name, url: already.browser_download_url || '' })
      continue
    }
    const blob = await openAsBlob(assetPath, { type: 'application/octet-stream' })
    const uploadResponse = await fetch(
      `${uploadBase}/releases/${release.id}/assets?name=${encodeURIComponent(name)}`,
      {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(blob.size),
        },
        body: blob,
      },
    )
    const uploadedAsset = await readJson(uploadResponse, `上传 ${name} 到 GitHub Release`)
    uploaded.push({ name, url: uploadedAsset?.browser_download_url || '' })
  }
  console.log(`[release] GitHub Release 已更新：https://github.com/${owner}/${repo}/releases/tag/${tagName}`)
  for (const asset of uploaded) {
    if (asset.url) console.log(`[release] ${asset.name}: ${asset.url}`)
  }
}

async function main() {
  const version = readDesktopVersion()
  if (!skipBuild) {
    run('pnpm run dist:desktop:win')
  }
  const exePath = join(releaseDir, `local-notes-${version}-x64.exe`)
  if (!existsSync(exePath)) fail(`安装包不存在：${exePath}`)
  mkdirSync(releaseDir, { recursive: true })
  const sourceZipPath = createSourceZip(version)
  const assets = [exePath, sourceZipPath]
  console.log('[release] 生成完成：')
  for (const assetPath of assets) {
    console.log(`[release] ${assetPath}`)
  }
  if (publishGithub) {
    await publishToGithub(version, assets)
  } else if (publish) {
    await publishToGitee(version, assets)
  } else {
    console.log('[release] 仅生成文件；上传 GitHub Release 请执行 pnpm run release:github')
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
