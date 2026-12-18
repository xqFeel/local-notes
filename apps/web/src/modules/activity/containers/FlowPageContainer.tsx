import {
  APP_EVENT,
  api,
  flowDisplayName,
  flowPathToUrl,
  normalizeEntryName,
  routePathFromParam,
} from '@local-notes/shared'
import { DocumentSkeleton, PromptDialog, StatusDot, type StatusTone } from '@local-notes/ui'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { confirmAction, notice } from '@/modules/feedback'
import {
  linkedFlowUrl,
  linkedGroupsApi,
  permissionLabel,
  useLinkedGroupsStore,
  type LinkedPermission,
} from '@/modules/folder-import'
import { GlossaryPanelContainer } from '@/modules/glossary'
import { ActivityView } from '../components/ActivityView'
import {
  deleteFlowFile,
  fetchFlowFile,
  FLOW_KIND,
  FLOW_SCHEMA_VERSION,
  renameFlowFile,
  saveFlowFile,
  type FlowDocument,
} from '../api/flows'
import { useActivityStore } from '../store/activityStore'
import { ActivityCanvasContainer, type ActivityCanvasHandle } from './ActivityCanvasContainer'
import '../activity.css'

function parentPath(path: string): string {
  const index = path.lastIndexOf('/')
  return index >= 0 ? path.slice(0, index) : ''
}

function notifyTreeRefresh() {
  window.dispatchEvent(new CustomEvent(APP_EVENT.treeRefresh))
}

function exportTarget(flowPath: string): string {
  const dir = parentPath(flowPath)
  const base = flowDisplayName(flowPath.split('/').pop() ?? '') || '流程'
  return dir ? `${dir}/导出/${base}.md` : `导出/${base}.md`
}

function currentDocument(): FlowDocument {
  const state = useActivityStore.getState()
  return {
    kind: FLOW_KIND,
    schemaVersion: FLOW_SCHEMA_VERSION,
    updatedAt: new Date().toISOString(),
    frames: state.frames,
    nodes: state.nodes,
    edges: state.edges,
    sequence: state.sequence,
  }
}

/** Route container for one independent `.flow.json` file. */
export function FlowPageContainer() {
  const navigate = useNavigate()
  const params = useParams()
  const path = routePathFromParam(params['*'])
  const groupId = params.groupId
  const isLinked = Boolean(groupId)
  const linkedGroupsLoaded = useLinkedGroupsStore((state) => state.loaded)
  const linkedGroup = useLinkedGroupsStore((state) =>
    groupId ? state.groups.find((group) => group.id === groupId) : undefined,
  )
  useEffect(() => {
    if (groupId && !linkedGroupsLoaded) void useLinkedGroupsStore.getState().load()
  }, [groupId, linkedGroupsLoaded])
  const linkedPermission: LinkedPermission = linkedGroup?.permission ?? 'readonly'
  const readOnly = isLinked && linkedPermission === 'readonly'
  const canManageFiles = !isLinked || linkedPermission === 'full'
  const canvasRef = useRef<ActivityCanvasHandle>(null)

  const [loading, setLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [sourceOpen, setSourceOpen] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [hasSaved, setHasSaved] = useState(false)
  const [diagnostics, setDiagnostics] = useState('')
  const [renameOpen, setRenameOpen] = useState(false)

  const pathRef = useRef(path)
  const readOnlyRef = useRef(readOnly)
  const loadedIsLinkedRef = useRef(false)
  const loadedGroupIdRef = useRef<string | undefined>(undefined)
  const loadedReadOnlyRef = useRef(false)
  const canManageFilesRef = useRef(canManageFiles)
  const baseHashRef = useRef('')
  const dirtyRef = useRef(false)
  const loadedRef = useRef(false)
  const savingRef = useRef(false)
  const saveTimerRef = useRef<number | undefined>(undefined)
  const saveFlowRef = useRef<(force?: boolean) => Promise<boolean>>(async () => false)
  const fitTimerRef = useRef<number | undefined>(undefined)

  pathRef.current = path
  readOnlyRef.current = readOnly
  if (loadedIsLinkedRef.current === isLinked && loadedGroupIdRef.current === groupId) {
    loadedReadOnlyRef.current = readOnly
  }
  canManageFilesRef.current = canManageFiles

  useEffect(() => {
    let disposed = false
    let unsubscribe: (() => void) | undefined
    const loadToken = Symbol(path)
    let activeToken = loadToken

    setLoading(true)
    setLoaded(false)
    setError('')
    setDiagnostics('')
    setHasSaved(false)
    setDirty(false)
    dirtyRef.current = false
    loadedRef.current = false
    loadedIsLinkedRef.current = false
    loadedGroupIdRef.current = undefined
    loadedReadOnlyRef.current = false
    baseHashRef.current = ''

    const scheduleSave = () => {
      window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = window.setTimeout(() => {
        void saveFlowRef.current()
      }, 1000)
    }

    const saveNow = async (force = false): Promise<boolean> => {
      if (!loadedRef.current || activeToken !== loadToken) return true
      if (loadedReadOnlyRef.current) {
        dirtyRef.current = false
        setDirty(false)
        return true
      }
      if (!force && !dirtyRef.current) return true
      if (savingRef.current) return false
      const targetPath = path
      const startIsLinked = loadedIsLinkedRef.current
      const startGroupId = loadedGroupIdRef.current
      const snapshot = currentDocument()
      dirtyRef.current = false
      setDirty(false)
      savingRef.current = true
      setSaving(true)
      try {
        let hash: string
        if (startIsLinked && startGroupId) {
          const response = await linkedGroupsApi.writeContent(startGroupId, {
            path: targetPath,
            flow: snapshot,
            base_hash: baseHashRef.current,
          })
          if (response.kind !== 'flow') throw new Error('文件不是有效的 Flow 文档')
          hash = response.hash
        } else {
          const response = await saveFlowFile(targetPath, snapshot, baseHashRef.current)
          hash = response.hash
        }
        const active =
          pathRef.current === targetPath &&
          loadedIsLinkedRef.current === startIsLinked &&
          loadedGroupIdRef.current === startGroupId
        if (active) {
          baseHashRef.current = hash
          setHasSaved(true)
          setError('')
        }
        savingRef.current = false
        setSaving(false)
        if (dirtyRef.current && active) {
          scheduleSave()
        }
        return true
      } catch (err) {
        savingRef.current = false
        setSaving(false)
        if (
          pathRef.current === targetPath &&
          loadedIsLinkedRef.current === startIsLinked &&
          loadedGroupIdRef.current === startGroupId
        ) {
          dirtyRef.current = true
          setDirty(true)
          setError(err instanceof Error ? err.message : '保存 Flow 失败')
        }
        return false
      }
    }
    saveFlowRef.current = saveNow

    async function load() {
      if (!path) {
        setLoading(false)
        setError('缺少 Flow 文件路径')
        return
      }
      try {
        let response: {
          flow: FlowDocument
          hash: string
        }
        if (isLinked && groupId) {
          const linked = await linkedGroupsApi.readFile(groupId, path)
          if (linked.kind !== 'flow') throw new Error('文件不是有效的 Flow 文档')
          response = { flow: linked.flow, hash: linked.hash }
        } else {
          response = await fetchFlowFile(path)
        }
        if (disposed || activeToken !== loadToken) return
        const flow = response.flow
        if (flow.kind !== FLOW_KIND) {
          throw new Error('文件不是有效的 Flow 文档')
        }
        if (flow.schemaVersion !== FLOW_SCHEMA_VERSION) {
          throw new Error(`不支持的 Flow 版本：${flow.schemaVersion}`)
        }
        baseHashRef.current = response.hash
        loadedIsLinkedRef.current = isLinked
        loadedGroupIdRef.current = groupId
        loadedReadOnlyRef.current = readOnlyRef.current
        const repaired = useActivityStore.getState().hydrate({
          frames: flow.frames,
          nodes: flow.nodes,
          edges: flow.edges,
          sequence: flow.sequence ?? 0,
        })
        loadedRef.current = true
        setLoading(false)
        setLoaded(true)
        window.clearTimeout(fitTimerRef.current)
        fitTimerRef.current = window.setTimeout(() => {
          canvasRef.current?.fitAll()
        }, 120)
        unsubscribe = useActivityStore.subscribe((state, previous) => {
          if (disposed || !loadedRef.current) return
          if (state.version === previous.version) return
          if (loadedReadOnlyRef.current) return
          dirtyRef.current = true
          setDirty(true)
          scheduleSave()
        })
        if (repaired && !loadedReadOnlyRef.current) {
          dirtyRef.current = true
          setDirty(true)
          scheduleSave()
        }
      } catch (err) {
        if (disposed || activeToken !== loadToken) return
        loadedRef.current = false
        loadedIsLinkedRef.current = false
        loadedGroupIdRef.current = undefined
        loadedReadOnlyRef.current = false
        setLoading(false)
        setLoaded(false)
        setError(err instanceof Error ? err.message : '加载 Flow 失败')
      }
    }

    void load()

    return () => {
      window.clearTimeout(saveTimerRef.current)
      window.clearTimeout(fitTimerRef.current)
      unsubscribe?.()
      if (loadedRef.current && dirtyRef.current) {
        // Capture and save the previous document before the next file loads.
        void saveNow(true)
      }
      loadedRef.current = false
      disposed = true
      activeToken = Symbol()
    }
  }, [path, groupId, isLinked])

  function showDiagnostic(message: string) {
    setDiagnostics(message)
  }

  async function saveExport(markdown: string): Promise<boolean> {
    const target = exportTarget(path)
    try {
      if (isLinked && groupId) {
        try {
          const existing = await linkedGroupsApi.readFile(groupId, target)
          if (existing.kind !== 'markdown') throw new Error('导出目标不是 Markdown 文档')
          await linkedGroupsApi.writeContent(groupId, {
            path: target,
            content: markdown,
            base_hash: existing.hash,
          })
        } catch {
          try {
            await linkedGroupsApi.createFile(groupId, target, markdown)
          } catch {
            await linkedGroupsApi.writeContent(groupId, { path: target, content: markdown })
          }
        }
        await useLinkedGroupsStore.getState().refreshGroup(groupId)
      } else {
        let exists = false
        try {
          await api.get<{ hash: string }>(`/files/content?path=${encodeURIComponent(target)}`)
          exists = true
        } catch {
          // Missing export file: create below.
        }
        if (!exists) {
          try {
            await api.post('/files', { path: target, content: markdown })
          } catch {
            // Concurrent export may have created it; PUT still applies.
          }
        }
        await api.put('/files/content', { path: target, content: markdown })
        notifyTreeRefresh()
      }
      notice.success(`已导出到 ${target}`)
      return true
    } catch (err) {
      notice.error(err instanceof Error ? err.message : '导出失败')
      return false
    }
  }

  async function confirmRename(value: string) {
    if (!canManageFilesRef.current) return
    setRenameOpen(false)
    const normalized = normalizeEntryName(value, 'flow')
    if (normalized.error) {
      notice.error(normalized.error)
      return
    }
    const target = parentPath(path)
      ? `${parentPath(path)}/${normalized.name}`
      : normalized.name
    if (target === path) return
    const saved = await saveFlowRef.current(true)
    if (!saved) return
    try {
      if (isLinked && groupId) {
        await linkedGroupsApi.renameFile(groupId, path, target)
        await useLinkedGroupsStore.getState().refreshGroup(groupId)
        dirtyRef.current = false
        loadedRef.current = false
        navigate(linkedFlowUrl(groupId, target))
      } else {
        await renameFlowFile(path, target)
        dirtyRef.current = false
        loadedRef.current = false
        notifyTreeRefresh()
        navigate(flowPathToUrl(target))
      }
    } catch (err) {
      notice.error(err instanceof Error ? err.message : '重命名失败')
    }
  }

  async function deleteCurrent() {
    if (!canManageFilesRef.current) return
    const confirmed = await confirmAction({
      title: '删除流程',
      message: `删除流程 ${flowDisplayName(path.split('/').pop() ?? '')}？只删除流程文件，不影响 Markdown 文档。`,
      confirmText: '删除',
      danger: true,
    })
    if (!confirmed) return
    try {
      if (isLinked && groupId) {
        await linkedGroupsApi.deleteFile(groupId, path)
        await useLinkedGroupsStore.getState().refreshGroup(groupId)
      } else {
        await deleteFlowFile(path)
        notifyTreeRefresh()
      }
      dirtyRef.current = false
      loadedRef.current = false
      window.clearTimeout(saveTimerRef.current)
      navigate('/doc')
    } catch (err) {
      notice.error(err instanceof Error ? err.message : '删除失败')
    }
  }

  const title = flowDisplayName(path.split('/').pop() ?? '') || '流程'
  let tone: StatusTone = 'success'
  let statusLabel = hasSaved ? '已保存' : '未修改'
  if (error) {
    tone = 'danger'
    statusLabel = '保存失败'
  } else if (saving) {
    tone = 'saving'
    statusLabel = '保存中…'
  } else if (dirty) {
    tone = 'dirty'
    statusLabel = '未保存'
  }

  return (
    <section className="doc-view flow-page">
      <header className="doc-topbar flow-topbar">
        <div className="topbar-left">
          <span className="flow-topbar-icon" aria-hidden="true">
            <svg viewBox="0 0 16 16" fill="none">
              <rect x="2" y="2.5" width="5" height="4" rx="1" stroke="currentColor" strokeWidth="1.2" />
              <rect x="9" y="9.5" width="5" height="4" rx="1" stroke="currentColor" strokeWidth="1.2" />
              <path d="M4.5 6.5v3.2c0 1 .8 1.8 1.8 1.8h2.7" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
            </svg>
          </span>
          <span className="doc-title" title={title}>
            {title}
          </span>
          {isLinked ? (
            <span className={`linked-permission-badge is-${linkedPermission} flow-linked-badge`}>
              {permissionLabel(linkedPermission)}
            </span>
          ) : null}
          <StatusDot tone={tone} className="doc-status-dot" title={statusLabel} />
        </div>
        <div className="flow-topbar-actions">
          {canManageFiles ? (
            <>
              <button type="button" className="flow-topbar-button" onClick={() => setRenameOpen(true)}>
                重命名
              </button>
              <button type="button" className="flow-topbar-button danger" onClick={() => void deleteCurrent()}>
                删除
              </button>
            </>
          ) : null}
        </div>
      </header>

      {error ? <p className="doc-error">{error}</p> : null}
      {diagnostics ? <p className="doc-notice">{diagnostics}</p> : null}

      {loading ? (
        <div className="doc-empty">
          <DocumentSkeleton label="正在加载 Flow…" />
        </div>
      ) : !loaded ? (
        <div className="doc-empty flow-empty-error">
          <p>{error || 'Flow 文件不存在'}</p>
        </div>
      ) : (
        <div className="doc-body">
          <div className="doc-main doc-activity-main">
            <ActivityView
              sourceOpen={sourceOpen}
              onToggleSource={() => setSourceOpen((value) => !value)}
              canvas={
                <ActivityCanvasContainer
                  ref={canvasRef}
                  readOnly={readOnly}
                  exportTitle={title}
                  onExport={
                    !isLinked || linkedPermission === 'full'
                      ? async (markdown) => {
                          const ok = await saveExport(markdown)
                          showDiagnostic(ok ? '' : '导出失败，请检查 Vault 权限或导出路径')
                          return ok
                        }
                      : undefined
                  }
                />
              }
              glossary={<GlossaryPanelContainer />}
            />
          </div>
        </div>
      )}

      <PromptDialog
        open={renameOpen}
        title="重命名流程"
        label="流程名称"
        initial={title}
        confirmText="保存"
        onConfirm={(value) => void confirmRename(value)}
        onCancel={() => setRenameOpen(false)}
      />
    </section>
  )
}
