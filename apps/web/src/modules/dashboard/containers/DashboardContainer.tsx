import {
  api,
  APP_EVENT,
  docPathToUrl,
  markWorkspaceReady,
  readWorkspaceReady,
} from '@local-notes/shared'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { confirmAction, notice } from '@/modules/feedback'
import {
  folderImportApi,
  type WorkspaceInspection,
} from '@/modules/folder-import'
import { useEventsStore } from '@/modules/realtime'
import { useTreeStore, type TreeNode } from '@/modules/tree'
import { DashboardView, type DashboardStats, type DashboardTag } from '../components/DashboardView'
import '../dashboard.css'

function flatten(nodes: TreeNode[]): TreeNode[] {
  return nodes.flatMap((node) =>
    node.type === 'dir' ? flatten(node.children ?? []) : [node],
  )
}

/** Container for the landing dashboard: workspace setup, stats, tags and recent docs. */
export function DashboardContainer() {
  const navigate = useNavigate()
  const version = useEventsStore((state) => state.version)
  const loadTree = useTreeStore((state) => state.load)

  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [tags, setTags] = useState<DashboardTag[]>([])
  const [recent, setRecent] = useState<TreeNode[]>([])
  const [loading, setLoading] = useState(true)
  const [defaultVaultPath, setDefaultVaultPath] = useState('')
  const [currentVaultPath, setCurrentVaultPath] = useState('')
  const [selectedPath, setSelectedPath] = useState('')
  const [workspaceBusy, setWorkspaceBusy] = useState(false)
  const [workspaceReady, setWorkspaceReady] = useState(() => readWorkspaceReady())
  const [inspection, setInspection] = useState<WorkspaceInspection | null>(null)
  const [inspectionLoading, setInspectionLoading] = useState(false)
  const [inspectionError, setInspectionError] = useState('')
  const inspectTokenRef = useRef(0)
  const loadTokenRef = useRef(0)
  const abortRef = useRef<AbortController | null>(null)
  const hasLoadedRef = useRef(false)
  const vaultLoadedRef = useRef(false)

  const load = useCallback(
    async (options: { background?: boolean } = {}) => {
      const background = Boolean(options.background) && hasLoadedRef.current
      const token = ++loadTokenRef.current
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      if (!background) setLoading(true)
      const statsRequest = api.get<DashboardStats>('/stats', {
        signal: controller.signal,
      })
      const tagsRequest = api.get<{ items: DashboardTag[] }>('/tags', {
        signal: controller.signal,
      })
      const vaultRequest = vaultLoadedRef.current
        ? Promise.resolve(null)
        : api.get<{ path?: string; default_path?: string }>('/vault', {
            signal: controller.signal,
          })
      const [statsResult, tagsResult, vaultResult] = await Promise.allSettled([
        statsRequest,
        tagsRequest,
        vaultRequest,
      ])
      if (token !== loadTokenRef.current) return
      if (statsResult.status === 'fulfilled') setStats(statsResult.value)
      else if (!background) setStats(null)
      if (tagsResult.status === 'fulfilled') {
        setTags(tagsResult.value.items.slice(0, 10))
      } else if (!background) {
        setTags([])
      }
      if (vaultResult.status === 'fulfilled' && vaultResult.value) {
        setDefaultVaultPath(vaultResult.value.default_path ?? '')
        setCurrentVaultPath(vaultResult.value.path ?? '')
        vaultLoadedRef.current = true
      }

      if (!useTreeStore.getState().loaded) await loadTree()
      if (token !== loadTokenRef.current) return
      const nodes = useTreeStore.getState().nodes
      setRecent(
        flatten(nodes)
          .filter((node) => node.type === 'file' && node.is_markdown !== false)
          .sort((left, right) => (right.mtime_ns ?? 0) - (left.mtime_ns ?? 0))
          .slice(0, 6),
      )
      hasLoadedRef.current = true
      setLoading(false)
    },
    [loadTree],
  )

  useEffect(() => {
    void load()
    return () => {
      loadTokenRef.current += 1
      abortRef.current?.abort()
    }
  }, [load])

  const skipVersionRef = useRef(true)
  useEffect(() => {
    if (skipVersionRef.current) {
      skipVersionRef.current = false
      return
    }
    const timer = window.setTimeout(() => {
      void load({ background: true })
    }, 300)
    return () => window.clearTimeout(timer)
  }, [version, load])

  function openDocument(path: string) {
    navigate(docPathToUrl(path))
  }

  function createDocument() {
    window.dispatchEvent(new CustomEvent(APP_EVENT.createDoc))
  }

  function createFolder() {
    window.dispatchEvent(new CustomEvent(APP_EVENT.createFolder))
  }

  function createFlow() {
    window.dispatchEvent(new CustomEvent(APP_EVENT.createFlow))
  }

  function selectWorkspacePath(nextPath: string) {
    setSelectedPath(nextPath)
    setInspection(null)
    setInspectionError('')
    const token = ++inspectTokenRef.current
    setInspectionLoading(true)
    void folderImportApi.inspectWorkspace(nextPath).then(
      (result) => {
        if (inspectTokenRef.current !== token) return
        setInspection(result)
        setInspectionLoading(false)
      },
      (error) => {
        if (inspectTokenRef.current !== token) return
        setInspectionError(
          error instanceof Error ? error.message : '无法检查目录内容',
        )
        setInspectionLoading(false)
      },
    )
  }

  async function pickWorkspace() {
    if (workspaceBusy) return
    setWorkspaceBusy(true)
    try {
      const result = await folderImportApi.pickFolder()
      if (result.cancelled || !result.path) return
      selectWorkspacePath(result.path)
    } catch (error) {
      notice.error(error instanceof Error ? error.message : '当前环境无法打开系统文件夹选择器')
    } finally {
      setWorkspaceBusy(false)
    }
  }

  function useDefaultWorkspace() {
    if (defaultVaultPath) selectWorkspacePath(defaultVaultPath)
  }

  async function switchWorkspace() {
    if (!selectedPath || workspaceBusy || inspectionLoading) return
    const notes: string[] = []
    if (inspection) {
      if (inspection.markdown + inspection.flows === 0) {
        notes.push('该目录中没有检测到 Markdown 文档或 .flow.json 流程文件。')
      }
      if (inspection.otherFiles > 0) {
        notes.push(
          `该目录包含 ${inspection.otherFiles} 个其他文件，这些文件会保留在原目录，但不会显示在目录树中，也不会被索引或编辑。`,
        )
      }
      if (inspection.truncated) {
        notes.push('目录文件较多，仅检查了前 5000 个文件。')
      }
    }
    const extra = notes.length ? `\n\n${notes.join('\n')}` : ''
    const action = workspaceReady ? '切换' : '绑定'
    const confirmed = await confirmAction({
      title: workspaceReady ? '切换工作区' : '绑定工作区',
      message: `确认${action}工作区：\n${selectedPath}${extra}\n\n${action}后请不要随意更改工作区，否则可能导致部分文件损坏。`,
      confirmText: workspaceReady ? '确认切换' : '确认绑定',
      danger: true,
    })
    if (!confirmed) return
    setWorkspaceBusy(true)
    try {
      const response = await api.put<{ path?: string }>('/vault', { path: selectedPath })
      markWorkspaceReady()
      setWorkspaceReady(true)
      notice.success(
        workspaceReady
          ? `已切换工作区：${response.path ?? selectedPath}`
          : `已绑定工作区：${response.path ?? selectedPath}`,
      )
      window.setTimeout(() => window.location.reload(), 150)
    } catch (error) {
      notice.error(error instanceof Error ? error.message : '切换工作区失败')
      setWorkspaceBusy(false)
    }
  }

  return (
    <DashboardView
      loading={loading}
      stats={stats}
      tags={tags}
      recent={recent}
      workspaceReady={workspaceReady}
      defaultVaultPath={defaultVaultPath}
      currentVaultPath={currentVaultPath}
      selectedPath={selectedPath}
      workspaceBusy={workspaceBusy}
      inspection={inspection}
      inspectionLoading={inspectionLoading}
      inspectionError={inspectionError}
      onOpenDocument={openDocument}
      onCreateDocument={createDocument}
      onCreateFolder={createFolder}
      onCreateFlow={createFlow}
      onPickWorkspace={() => void pickWorkspace()}
      onUseDefaultWorkspace={useDefaultWorkspace}
      onSwitchWorkspace={() => void switchWorkspace()}
    />
  )
}
