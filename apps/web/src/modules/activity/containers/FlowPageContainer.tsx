import {
  APP_EVENT,
  flowDisplayName,
  flowPathToUrl,
  normalizeEntryName,
  routePathFromParam,
} from '@local-notes/shared'
import {
  DocumentSkeleton,
  DropdownMenu,
  EditIcon,
  IconButton,
  MoreIcon,
  PromptDialog,
  StatusDot,
  Tooltip,
  type StatusTone,
} from '@local-notes/ui'
import clsx from 'clsx'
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
import {
  DEFAULT_FLOW3D_GRID,
  Flow3DCanvasContainer,
  buildFlow3DDocument,
  useFlow3DStore,
} from '@/modules/flow-3d'
import { ActivityView } from '../components/ActivityView'
import {
  deleteFlowFile,
  fetchFlowFile,
  FLOW_KIND,
  FLOW_SCHEMA_VERSION,
  renameFlowFile,
  type FlowDocument,
} from '../api/flows'
import { FlowSaveSession, type FlowSaveStatus } from '../model/flowSaveSession'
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

type ActivitySnapshot = ReturnType<typeof useActivityStore.getState>

function snapshotDocument(
  state: ActivitySnapshot = useActivityStore.getState(),
  base?: Record<string, unknown> | null,
): FlowDocument {
  return {
    ...(base ?? {}),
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
  const [dimension, setDimension] = useState<'2d' | '3d'>('2d')
  const [loadVersion, setLoadVersion] = useState(0)
  const [switchingDimension, setSwitchingDimension] = useState(false)
  const [sourceOpen, setSourceOpen] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [hasSaved, setHasSaved] = useState(false)
  const [renameOpen, setRenameOpen] = useState(false)

  const readOnlyRef = useRef(readOnly)
  const loadedIsLinkedRef = useRef(false)
  const loadedGroupIdRef = useRef<string | undefined>(undefined)
  const loadedReadOnlyRef = useRef(false)
  const canManageFilesRef = useRef(canManageFiles)
  const loadedRef = useRef(false)
  const activeSessionRef = useRef<FlowSaveSession | null>(null)
  const loadedFlowRef = useRef<Record<string, unknown> | null>(null)

  readOnlyRef.current = readOnly
  canManageFilesRef.current = canManageFiles

  useEffect(() => {
    if (
      loadedRef.current &&
      loadedIsLinkedRef.current === isLinked &&
      loadedGroupIdRef.current === groupId
    ) {
      loadedReadOnlyRef.current = readOnly
      activeSessionRef.current?.setReadOnly(readOnly)
      useFlow3DStore.getState().setReadOnly(readOnly)
    }
  }, [readOnly, isLinked, groupId])

  useEffect(() => {
    let disposed = false
    let unsubscribe: (() => void) | undefined
    let session: FlowSaveSession | undefined
    const loadToken = Symbol(path)
    let activeToken = loadToken

    setLoading(true)
    setLoaded(false)
    setError('')
    setConflict(false)
    setHasSaved(false)
    setDirty(false)
    setSaving(false)
    loadedRef.current = false
    loadedIsLinkedRef.current = false
    loadedGroupIdRef.current = undefined
    loadedReadOnlyRef.current = false
    activeSessionRef.current = null
    loadedFlowRef.current = null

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
        loadedIsLinkedRef.current = isLinked
        loadedGroupIdRef.current = groupId
        loadedReadOnlyRef.current = readOnlyRef.current
        loadedFlowRef.current = flow as unknown as Record<string, unknown>
        const is3d = flow.dimension === '3d'
        setDimension(is3d ? '3d' : '2d')
        const repaired = is3d
          ? useFlow3DStore.getState().hydrate(flow as unknown as Record<string, unknown>).repaired
          : useActivityStore.getState().hydrate({
              frames: flow.frames,
              nodes: flow.nodes,
              edges: flow.edges,
              sequence: flow.sequence ?? 0,
            })
        if (is3d) {
          useFlow3DStore.getState().setReadOnly(loadedReadOnlyRef.current)
        }
        loadedRef.current = true
        setLoading(false)
        setLoaded(true)

        const nextSession = new FlowSaveSession({
          path,
          isLinked,
          groupId,
          baseHash: response.hash,
          readOnly: loadedReadOnlyRef.current,
          onStatus: (status: FlowSaveStatus) => {
            if (disposed) return
            setSaving(status.saving)
            setDirty(status.dirty)
            setConflict(status.conflict)
            setHasSaved(status.hasSaved)
            setError(status.error ?? '')
          },
        })
        session = nextSession
        activeSessionRef.current = nextSession
        unsubscribe = is3d
          ? useFlow3DStore.subscribe((state, previous) => {
              if (disposed || !loadedRef.current) return
              if (state.version === previous.version) return
              if (loadedReadOnlyRef.current) return
              nextSession.markDirty(
                buildFlow3DDocument(state, loadedFlowRef.current ?? undefined, '3d'),
              )
            })
          : useActivityStore.subscribe((state, previous) => {
              if (disposed || !loadedRef.current) return
              if (state.version === previous.version) return
              if (loadedReadOnlyRef.current) return
              nextSession.markDirty(snapshotDocument(state, loadedFlowRef.current))
            })
        if (repaired && !loadedReadOnlyRef.current) {
          nextSession.markDirty(
            is3d
              ? buildFlow3DDocument(
                  useFlow3DStore.getState(),
                  loadedFlowRef.current ?? undefined,
                  '3d',
                )
              : snapshotDocument(useActivityStore.getState(), loadedFlowRef.current),
          )
        }
      } catch (err) {
        if (disposed || activeToken !== loadToken) return
        loadedRef.current = false
        loadedIsLinkedRef.current = false
        loadedGroupIdRef.current = undefined
        loadedReadOnlyRef.current = false
        setLoading(false)
        setLoaded(false)
        const message = err instanceof Error ? err.message : '加载 Flow 失败'
        setError(message)
        notice.error(message)
      }
    }

    void load()

    return () => {
      unsubscribe?.()
      disposed = true
      loadedRef.current = false
      activeSessionRef.current = null
      if (session) {
        const previousSession = session
        void previousSession.flushAll().finally(() => previousSession.dispose())
      }
      activeToken = Symbol()
    }
  }, [path, groupId, isLinked, loadVersion])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 's') return
      const session = activeSessionRef.current
      if (!session) return
      event.preventDefault()
      void session.flushAll()
    }
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!activeSessionRef.current?.hasUnsavedChanges()) return
      event.preventDefault()
      event.returnValue = ''
    }
    const flushAutosave = () => {
      void activeSessionRef.current?.flushAll()
    }
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flushAutosave()
    }
    const handleOnline = () => {
      activeSessionRef.current?.retryNow()
    }
    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('beforeunload', handleBeforeUnload)
    window.addEventListener('pagehide', flushAutosave)
    window.addEventListener('blur', flushAutosave)
    window.addEventListener('online', handleOnline)
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('beforeunload', handleBeforeUnload)
      window.removeEventListener('pagehide', flushAutosave)
      window.removeEventListener('blur', flushAutosave)
      window.removeEventListener('online', handleOnline)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [])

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
    const session = activeSessionRef.current
    if (!session) return
    const saved = await session.flushAll()
    if (!saved) {
      notice.error('当前修改尚未保存，暂时无法重命名，请先处理保存错误')
      return
    }
    try {
      if (isLinked && groupId) {
        await linkedGroupsApi.renameFile(groupId, path, target)
        await useLinkedGroupsStore.getState().refreshGroup(groupId)
        session.cancel()
        activeSessionRef.current = null
        loadedRef.current = false
        navigate(linkedFlowUrl(groupId, target))
      } else {
        await renameFlowFile(path, target)
        session.cancel()
        activeSessionRef.current = null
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
    const session = activeSessionRef.current
    if (session) await session.pauseAndWait()
    try {
      if (isLinked && groupId) {
        await linkedGroupsApi.deleteFile(groupId, path)
        await useLinkedGroupsStore.getState().refreshGroup(groupId)
      } else {
        await deleteFlowFile(path)
        notifyTreeRefresh()
      }
      session?.cancel()
      activeSessionRef.current = null
      loadedRef.current = false
      navigate('/doc')
    } catch (err) {
      session?.resume()
      notice.error(err instanceof Error ? err.message : '删除失败')
    }
  }

  function reloadConflictFromDisk() {
    activeSessionRef.current?.cancel()
    window.location.reload()
  }

  async function overwriteConflictWithLocal() {
    const session = activeSessionRef.current
    if (!session) return
    const confirmed = await confirmAction({
      title: '以本地版本覆盖？',
      message: '磁盘上的文件已被修改。继续将使用当前页面内容覆盖磁盘版本。',
      confirmText: '覆盖',
      danger: true,
    })
    if (!confirmed) return
    const ok = await session.overwriteWithLocal()
    if (!ok) notice.error('覆盖失败，请检查文件权限或稍后重试')
  }

  async function switchDimension(next: '2d' | '3d') {
    if (next === dimension || switchingDimension) return
    const base = loadedFlowRef.current
    const defaultGrid = {
      unit: DEFAULT_FLOW3D_GRID.unit,
      max: [...DEFAULT_FLOW3D_GRID.max] as [number, number, number],
    }

    if (readOnly) {
      if (next === '3d') {
        const nextDoc = {
          ...(base ?? {}),
          ...snapshotDocument(useActivityStore.getState()),
          dimension: '3d',
          grid:
            base?.grid && typeof base.grid === 'object' && !Array.isArray(base.grid)
              ? base.grid
              : defaultGrid,
        } as unknown as Record<string, unknown>
        useFlow3DStore.getState().hydrate(nextDoc)
        useFlow3DStore.getState().setReadOnly(true)
        loadedFlowRef.current = nextDoc
        setDimension('3d')
      } else {
        const nextDoc = buildFlow3DDocument(
          useFlow3DStore.getState(),
          base ?? undefined,
          '2d',
        ) as unknown as Record<string, unknown>
        useActivityStore.getState().hydrate({
          frames: nextDoc.frames as never,
          nodes: nextDoc.nodes as never,
          edges: nextDoc.edges as never,
          sequence: Number(nextDoc.sequence ?? 0),
        })
        loadedFlowRef.current = nextDoc
        setDimension('2d')
      }
      return
    }

    const session = activeSessionRef.current
    if (!session) return
    setSwitchingDimension(true)
    try {
      let nextDoc: FlowDocument
      if (next === '3d') {
        const merged = {
          ...(base ?? {}),
          ...snapshotDocument(useActivityStore.getState()),
          dimension: '3d',
          grid:
            base?.grid && typeof base.grid === 'object' && !Array.isArray(base.grid)
              ? base.grid
              : defaultGrid,
        } as unknown as Record<string, unknown>
        useFlow3DStore.getState().hydrate(merged)
        nextDoc = buildFlow3DDocument(
          useFlow3DStore.getState(),
          base ?? undefined,
          '3d',
        ) as unknown as FlowDocument
      } else {
        nextDoc = buildFlow3DDocument(
          useFlow3DStore.getState(),
          base ?? undefined,
          '2d',
        ) as unknown as FlowDocument
      }
      session.markDirty(nextDoc)
      const saved = await session.flushAll()
      if (!saved) {
        notice.error('当前修改尚未保存，暂时无法切换 2D / 3D 视图')
        setSwitchingDimension(false)
        return
      }
      setSwitchingDimension(false)
      setLoadVersion((value) => value + 1)
    } catch (error) {
      notice.error(error instanceof Error ? error.message : '切换视图失败')
      setSwitchingDimension(false)
    }
  }

  const canUndo2D = useActivityStore((state) => state.past.length > 0)
  const canRedo2D = useActivityStore((state) => state.future.length > 0)
  const undo2D = useActivityStore((state) => state.undo)
  const redo2D = useActivityStore((state) => state.redo)
  const canUndo3D = useFlow3DStore((state) => state.past.length > 0)
  const canRedo3D = useFlow3DStore((state) => state.future.length > 0)
  const undo3D = useFlow3DStore((state) => state.undo)
  const redo3D = useFlow3DStore((state) => state.redo)
  const appearanceOpen3D = useFlow3DStore((state) => state.appearanceOpen)
  const toggleAppearance3D = useFlow3DStore((state) => state.toggleAppearance)
  const is3DView = dimension === '3d'
  const canUndo = is3DView ? canUndo3D : canUndo2D
  const canRedo = is3DView ? canRedo3D : canRedo2D
  const undo = is3DView ? undo3D : undo2D
  const redo = is3DView ? redo3D : redo2D

  const viewportKey = isLinked && groupId ? `linked:${groupId}:${path}` : `local:${path}`
  const flow3DViewportKey =
    isLinked && groupId
      ? `local-notes:flow3d-viewport:v1:linked:${groupId}:${path}`
      : `local-notes:flow3d-viewport:v1:vault:${path}`
  const title = flowDisplayName(path.split('/').pop() ?? '') || '流程'
  let tone: StatusTone = 'success'
  let statusLabel = hasSaved ? '已保存' : '未修改'
  if (conflict) {
    tone = 'danger'
    statusLabel = '保存冲突'
  } else if (error) {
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
          <div className="flow-dimension-switch" role="group" aria-label="流程图视图切换">
            <Tooltip content="2D 视图">
              <button
                type="button"
                className={dimension === '2d' ? 'active' : undefined}
                aria-label="切换 2D 视图"
                aria-pressed={dimension === '2d'}
                disabled={loading || switchingDimension}
                onClick={() => void switchDimension('2d')}
              >
                <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <rect x="2" y="2.5" width="5" height="4" rx="1" stroke="currentColor" strokeWidth="1.25" />
                  <rect x="9" y="9.5" width="5" height="4" rx="1" stroke="currentColor" strokeWidth="1.25" />
                  <path d="M4.5 6.5v3.2c0 1 .8 1.8 1.8 1.8h2.7" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
                </svg>
                <span>2D</span>
              </button>
            </Tooltip>
            <Tooltip content="3D 视图">
              <button
                type="button"
                className={dimension === '3d' ? 'active' : undefined}
                aria-label="切换 3D 视图"
                aria-pressed={dimension === '3d'}
                disabled={loading || switchingDimension}
                onClick={() => void switchDimension('3d')}
              >
                <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path d="M8 1.8 13.4 4.9v6.2L8 14.2 2.6 11.1V4.9z" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" />
                  <path d="m2.8 5 5.2 3 5.2-3M8 8v6" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round" />
                </svg>
                <span>3D</span>
              </button>
            </Tooltip>
          </div>
          <span className="doc-title" title={title}>
            {title}
          </span>
          {isLinked ? (
            <span className={`linked-permission-badge is-${linkedPermission} flow-linked-badge`}>
              {permissionLabel(linkedPermission)}
            </span>
          ) : null}
          <StatusDot tone={tone} className="doc-status-dot" title={statusLabel} />
          <IconButton
            label="撤销"
            title="撤销 (Ctrl+Z)"
            disabled={readOnly || !canUndo}
            onClick={undo}
          >
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="M6.2 4.2 3 7.3l3.2 3.1M3.4 7.3h6.2a3.2 3.2 0 0 1 0 6.4H6.2"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </IconButton>
          <IconButton
            label="重做"
            title="重做 (Ctrl+Shift+Z)"
            disabled={readOnly || !canRedo}
            onClick={redo}
          >
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path
                d="m9.8 4.2 3.2 3.1-3.2 3.1M12.6 7.3H6.4a3.2 3.2 0 0 0 0 6.4h3.4"
                stroke="currentColor"
                strokeWidth="1.3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </IconButton>
          {is3DView ? (
            <IconButton
              label="外观"
              title="外观设置"
              className={clsx(
                'flow3d-appearance-trigger',
                appearanceOpen3D && 'active',
              )}
              data-flow3d-appearance-trigger="true"
              onClick={toggleAppearance3D}
            >
              <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11"
                  stroke="currentColor"
                  strokeWidth="1.25"
                  strokeLinecap="round"
                />
                <circle cx="5" cy="4.5" r="1.7" fill="var(--surface, #0f172a)" stroke="currentColor" strokeWidth="1.25" />
                <circle cx="10.8" cy="8" r="1.7" fill="var(--surface, #0f172a)" stroke="currentColor" strokeWidth="1.25" />
                <circle cx="6.8" cy="11.5" r="1.7" fill="var(--surface, #0f172a)" stroke="currentColor" strokeWidth="1.25" />
              </svg>
            </IconButton>
          ) : null}
          {canManageFiles ? (
            <>
              <IconButton label="修改文件名" onClick={() => setRenameOpen(true)}>
                <EditIcon />
              </IconButton>
              <DropdownMenu
                trigger={({ toggle }) => (
                  <IconButton
                    label="更多"
                    onClick={(event) => {
                      event.stopPropagation()
                      toggle()
                    }}
                  >
                    <MoreIcon />
                  </IconButton>
                )}
              >
                {(close) => (
                  <div className="topbar-menu">
                    <button
                      type="button"
                      onClick={() => {
                        close()
                        setRenameOpen(true)
                      }}
                    >
                      重命名
                    </button>
                    <div className="topbar-menu-divider" />
                    <button
                      type="button"
                      className="danger"
                      onClick={() => {
                        close()
                        void deleteCurrent()
                      }}
                    >
                      删除
                    </button>
                  </div>
                )}
              </DropdownMenu>
            </>
          ) : null}
        </div>
      </header>

      {conflict ? (
        <div className="doc-notice flow-conflict-bar" role="alert">
          <span>文件已在磁盘上被修改，本地修改尚未保存。</span>
          <div className="flow-conflict-actions">
            <button
              type="button"
              className="flow-conflict-button"
              onClick={reloadConflictFromDisk}
            >
              重新加载磁盘版本
            </button>
            <button
              type="button"
              className="flow-conflict-button is-primary"
              onClick={() => void overwriteConflictWithLocal()}
            >
              以本地版本覆盖
            </button>
          </div>
        </div>
      ) : error ? (
        <p className="doc-error">{error}</p>
      ) : null}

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
            {is3DView ? (
              <Flow3DCanvasContainer
                key={flow3DViewportKey}
                readOnly={readOnly}
                viewportKey={flow3DViewportKey}
              />
            ) : (
              <ActivityView
                sourceOpen={sourceOpen}
                onToggleSource={() => setSourceOpen((value) => !value)}
                canvas={
                  <ActivityCanvasContainer
                    key={viewportKey}
                    ref={canvasRef}
                    readOnly={readOnly}
                    viewportKey={viewportKey}
                  />
                }
                glossary={<GlossaryPanelContainer />}
              />
            )}
          </div>
        </div>
      )}

      <PromptDialog
        open={renameOpen}
        title="修改文件名"
        label="文件名"
        initial={title}
        confirmText="保存"
        onConfirm={(value) => void confirmRename(value)}
        onCancel={() => setRenameOpen(false)}
      />
    </section>
  )
}
