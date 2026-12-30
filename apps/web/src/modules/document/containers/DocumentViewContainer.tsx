import {
  api,
  docDisplayName,
  docPathToUrl,
  extractOutline,
  loadCachedDocContent,
  normalizeEntryName,
  peekCachedDocContent,
  routePathFromParam,
  setCachedDocContent,
} from '@local-notes/shared'
import type { OutlineItem } from '@local-notes/shared'
import type { EditorHandle, OutlinePosition } from '@/modules/editor'
import { DocumentSkeleton, PromptDialog } from '@local-notes/ui'
import {
  lazy,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { confirmAction, notice as toast } from '@/modules/feedback'
import {
  linkedDocUrl,
  linkedGroupsApi,
  useLinkedGroupsStore,
  type LinkedPermission,
} from '@/modules/folder-import'
import { useEventsStore } from '@/modules/realtime'
import { useSettingsStore } from '@/modules/settings'
import {
  copyVaultPath,
  downloadVaultExport,
  isPathLockedBy,
  useLocksStore,
  useTreeStore,
} from '@/modules/tree'
import { AutosaveController, type AutosaveOutcome } from '../model/autosave'
import { AttachmentDialog, type AttachmentItem } from '../components/AttachmentDialog'
import { DocumentOutline } from '../components/DocumentOutline'
import { DocumentTopbar, type ViewMode } from '../components/DocumentTopbar'
import { DocumentView } from '../components/DocumentView'
import { SourceEditor } from '../components/SourceEditor'
import { DashboardContainer } from '@/modules/dashboard'
import '../document.css'

const BlockSuiteEditorContainer = lazy(() =>
  import('@/modules/editor').then((module) => ({
    default: module.BlockSuiteEditorContainer,
  })),
)
const GraphCanvasContainer = lazy(() =>
  import('@/modules/graph').then((module) => ({ default: module.GraphCanvasContainer })),
)

function perfMark(name: string) {
  if (typeof performance !== 'undefined' && typeof performance.mark === 'function') {
    performance.mark(name)
  }
}

function perfMeasure(name: string, start: string, end: string) {
  if (typeof performance === 'undefined' || typeof performance.measure !== 'function') return
  try {
    performance.measure(name, start, end)
  } catch {
    /* ignore missing marks */
  }
}

function docIdentityKey(groupId: string | undefined, path: string): string {
  return `${groupId ?? '__vault__'}\u0000${path}`
}

const DOC_CONTENT_TTL_MS = 60_000

interface FileContent {
  path: string
  content: string
  mtime_ns: number
  size: number
  hash: string
}

interface DocWarning {
  code: string
  message: string
  line: number
}

/** Route container for the document page: loading, saving and view orchestration. */
export function DocumentViewContainer() {
  const navigate = useNavigate()
  const params = useParams()
  const [searchParams] = useSearchParams()
  const path = routePathFromParam(params['*'])
  const groupId = params.groupId
  const isLinked = Boolean(groupId)
  const title = path.split('/').pop() ?? ''

  const linkedGroupsLoaded = useLinkedGroupsStore((state) => state.loaded)
  const linkedGroup = useLinkedGroupsStore((state) =>
    groupId ? state.groups.find((group) => group.id === groupId) : undefined,
  )
  useEffect(() => {
    if (groupId && !linkedGroupsLoaded) void useLinkedGroupsStore.getState().load()
  }, [groupId, linkedGroupsLoaded])
  const linkedPermission: LinkedPermission = linkedGroup?.permission ?? 'readonly'
  const lockPaths = useLocksStore((state) => state.paths)
  const lockUnlocks = useLocksStore((state) => state.unlocks)
  const locksLoaded = useLocksStore((state) => state.loaded)
  useEffect(() => {
    if (!locksLoaded) void useLocksStore.getState().load()
  }, [locksLoaded])
  const documentLocked =
    !isLinked && Boolean(path) && isPathLockedBy(lockPaths, lockUnlocks, path)
  const canEditContent = !isLinked || linkedPermission === 'edit' || linkedPermission === 'full'
  const readOnly = !canEditContent || documentLocked
  const canManageFiles = (!isLinked || linkedPermission === 'full') && !documentLocked

  const lineParam = useMemo(() => {
    const raw = searchParams.get('line')
    if (!raw) return null
    const parsed = Number(raw)
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : null
  }, [searchParams])

  const [content, setContentState] = useState('')
  const [savedContent, setSavedContent] = useState('')
  const [loading, setLoading] = useState(false)
  const [loadedContentKey, setLoadedContentKey] = useState('')
  const [editorReadyKey, setEditorReadyKey] = useState('')
  const [loadedDocPath, setLoadedDocPath] = useState('')
  const [loadedDocGroupId, setLoadedDocGroupId] = useState<string | undefined>(undefined)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [warnings, setWarnings] = useState<DocWarning[]>([])
  const [attachments, setAttachments] = useState<AttachmentItem[]>([])
  const [assetsPath, setAssetsPath] = useState('')
  const [attachmentsOpen, setAttachmentsOpen] = useState(false)
  const [externalChange, setExternalChange] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [hasSaved, setHasSaved] = useState(false)
  const [editing, setEditing] = useState(false)
  const [view, setView] = useState<ViewMode>('document')
  const [renameOpen, setRenameOpen] = useState(false)
  const [activeOutlineId, setActiveOutlineId] = useState('')
  const autosaveEnabled = useSettingsStore((state) => state.autosave)
  const autosaveDebounceMs = useSettingsStore((state) => state.autosaveDebounceMs)

  const editorRef = useRef<EditorHandle>(null)
  const contentRef = useRef('')
  const savedContentRef = useRef('')
  const baseHashRef = useRef('')
  const editingRef = useRef(false)
  const conflictRef = useRef(false)
  const viewRef = useRef<ViewMode>('document')
  const pathRef = useRef(path)
  const readOnlyRef = useRef(readOnly)
  const loadedIsLinkedRef = useRef(false)
  const loadedGroupIdRef = useRef<string | undefined>(undefined)
  const loadedReadOnlyRef = useRef(false)
  const loadedPathRef = useRef('')
  const ignoreSelfSaveUntilRef = useRef(0)
  const editSeqRef = useRef(0)
  const loadingRef = useRef(loading)
  const pendingLineRef = useRef<number | null>(null)
  const saveChainsRef = useRef(new Map<string, Promise<AutosaveOutcome>>())
  const docBaseHashesRef = useRef(new Map<string, string>())
  const dirtyRef = useRef(false)
  const saveRef = useRef<
    (force?: boolean, silent?: boolean, useContent?: boolean) => Promise<AutosaveOutcome>
  >(async () => 'skipped')
  const flushActiveDocumentRef = useRef<() => Promise<AutosaveOutcome>>(async () => 'skipped')
  const editorUnmountFlushRef = useRef<Promise<string> | null>(null)
  const autosaveRef = useRef<AutosaveController | null>(null)
  if (!autosaveRef.current) {
    autosaveRef.current = new AutosaveController({
      save: () => saveRef.current(false, true),
      debounceMs: 1500,
      maxWaitMs: 8000,
      onRetryExhausted: () => {
        setError('自动保存失败，请手动保存（Ctrl/Cmd+S）')
      },
    })
  }

  pathRef.current = path
  readOnlyRef.current = readOnly
  if (loadedIsLinkedRef.current === isLinked && loadedGroupIdRef.current === groupId) {
    loadedReadOnlyRef.current = readOnly
  }
  loadingRef.current = loading
  conflictRef.current = conflict
  viewRef.current = view
  editingRef.current = editing
  const dirty = editing || content !== savedContent
  dirtyRef.current = dirty

  function isDocumentDirtyNow(): boolean {
    return editingRef.current || contentRef.current !== savedContentRef.current
  }

  const metaTimerRef = useRef<number | undefined>(undefined)
  const attachmentsTimerRef = useRef<number | undefined>(undefined)
  const attachmentsCacheRef = useRef<
    Map<string, { items: AttachmentItem[]; assetsPath: string; at: number }>
  >(new Map())
  const loadTokenRef = useRef(0)
  const loadDelayRef = useRef<number | undefined>(undefined)
  const lastPathChangeRef = useRef(0)
  const pathChangeHistoryRef = useRef<number[]>([])
  const lineEffectMountedRef = useRef(false)

  const deferredContent = useDeferredValue(content)
  const outline = useMemo<OutlineItem[]>(
    () => extractOutline(deferredContent).filter((item) => item.level <= 3),
    [deferredContent],
  )
  const outlineRef = useRef(outline)
  outlineRef.current = outline

  const outlineContainerRef = useRef<HTMLElement | null>(null)
  const outlineSyncTimerRef = useRef<number | undefined>(undefined)
  const lastOutlineSyncRef = useRef(0)
  const outlineLockIdRef = useRef<string | null>(null)
  const syncOutlineRef = useRef<() => void>(() => undefined)

  function updateContent(next: string) {
    contentRef.current = next
    setContentState(next)
  }

  function updatePendingLine(next: number | null) {
    pendingLineRef.current = next
  }

  // The file name is the document title; there is no separate title field.
  const displayTitle = docDisplayName(title)

  async function loadDocumentWarnings(targetPath = path) {
    if (!targetPath || isLinked) {
      setWarnings([])
      return
    }
    try {
      const meta = await api.get<{ warnings?: DocWarning[] }>(
        `/docs/by-path?path=${encodeURIComponent(targetPath)}`,
      )
      if (pathRef.current !== targetPath) return
      setWarnings(meta.warnings ?? [])
    } catch {
      if (pathRef.current === targetPath) setWarnings([])
    }
  }

  function getCachedAttachments(targetPath: string, maxAgeMs: number) {
    const cache = attachmentsCacheRef.current
    const cached = cache.get(targetPath)
    if (!cached) return null
    if (Date.now() - cached.at > maxAgeMs) {
      cache.delete(targetPath)
      return null
    }
    cache.delete(targetPath)
    cache.set(targetPath, cached)
    return cached
  }

  function setCachedAttachments(
    targetPath: string,
    value: { items: AttachmentItem[]; assetsPath: string; at: number },
  ) {
    const cache = attachmentsCacheRef.current
    cache.delete(targetPath)
    cache.set(targetPath, value)
    while (cache.size > 8) {
      const oldest = cache.keys().next().value
      if (oldest === undefined) break
      cache.delete(oldest)
    }
  }

  async function loadAttachments(targetPath = path, force = false) {
    if (!targetPath || isLinked) {
      setAttachments([])
      setAssetsPath('')
      return
    }
    const cached = !force ? getCachedAttachments(targetPath, 10_000) : null
    if (cached) {
      if (pathRef.current === targetPath) {
        setAttachments(cached.items)
        setAssetsPath(cached.assetsPath)
      }
      return
    }
    try {
      const result = await api.get<{
        assets_path: string
        items: AttachmentItem[]
      }>(`/docs/attachments?path=${encodeURIComponent(targetPath)}`)
      setCachedAttachments(targetPath, {
        items: result.items,
        assetsPath: result.assets_path,
        at: Date.now(),
      })
      if (pathRef.current === targetPath) {
        setAttachments(result.items)
        setAssetsPath(result.assets_path)
      }
    } catch {
      if (pathRef.current === targetPath) {
        setAttachments([])
        setAssetsPath('')
      }
    }
  }

  function scheduleAttachments(targetPath = path) {
    window.clearTimeout(attachmentsTimerRef.current)
    attachmentsTimerRef.current = window.setTimeout(() => {
      void loadAttachments(targetPath)
    }, 900)
  }

  function openAttachments() {
    if (!path || isLinked) return
    setAttachmentsOpen(true)
    const cached = getCachedAttachments(path, 3000)
    if (cached) {
      setAttachments(cached.items)
      setAssetsPath(cached.assetsPath)
      return
    }
    void loadAttachments(path, true)
  }

  function scheduleMetaRefresh() {
    window.clearTimeout(metaTimerRef.current)
    metaTimerRef.current = window.setTimeout(() => {
      const target = pathRef.current
      if (!target) return
      void loadDocumentWarnings(target)
      void loadAttachments(target)
    }, 600)
  }

  const handleOutlineScroll = useCallback(() => {
    const now = performance.now()
    const elapsed = now - lastOutlineSyncRef.current
    window.clearTimeout(outlineSyncTimerRef.current)
    if (elapsed >= 40) {
      lastOutlineSyncRef.current = now
      syncOutlineRef.current()
      return
    }
    outlineSyncTimerRef.current = window.setTimeout(() => {
      lastOutlineSyncRef.current = performance.now()
      syncOutlineRef.current()
    }, 40 - elapsed)
  }, [])

  const handleOutlineUserScroll = useCallback(() => {
    outlineLockIdRef.current = null
  }, [])

  const stopOutlineTracking = useCallback(() => {
    window.clearTimeout(outlineSyncTimerRef.current)
    const container = outlineContainerRef.current
    container?.removeEventListener('scroll', handleOutlineScroll)
    container?.removeEventListener('wheel', handleOutlineUserScroll)
    container?.removeEventListener('touchstart', handleOutlineUserScroll)
    container?.removeEventListener('pointerdown', handleOutlineUserScroll)
    container?.removeEventListener('keydown', handleOutlineUserScroll)
    outlineContainerRef.current = null
  }, [handleOutlineScroll, handleOutlineUserScroll])

  function syncOutline() {
    const items = outlineRef.current
    if (!items.length) {
      setActiveOutlineId('')
      return
    }

    const lockedId = outlineLockIdRef.current
    if (lockedId) {
      if (items.some((item) => item.id === lockedId)) {
        setActiveOutlineId(lockedId)
        return
      }
      outlineLockIdRef.current = null
    }

    const container = outlineContainerRef.current
    const positions: OutlinePosition[] = editorRef.current?.getOutlinePositions() ?? []
    if (!positions.length) {
      setActiveOutlineId(items[0]?.id ?? '')
      return
    }

    if (container && container.scrollHeight > container.clientHeight + 1) {
      const atBottom =
        container.scrollTop + container.clientHeight >= container.scrollHeight - 2
      if (atBottom) {
        setActiveOutlineId(items[items.length - 1]?.id ?? '')
        return
      }
    }

    const threshold = (container?.scrollTop ?? 0) + 96
    let index = 0
    positions.forEach((position, positionIndex) => {
      if (position.top <= threshold) index = positionIndex
    })
    const active = items[Math.min(index, items.length - 1)] ?? items[0]
    setActiveOutlineId(active?.id ?? '')
  }
  syncOutlineRef.current = syncOutline

  const setupOutlineTracking = useCallback(() => {
    stopOutlineTracking()
    if (viewRef.current !== 'document') return
    window.setTimeout(() => {
      const container = editorRef.current?.getScrollContainer()
      if (!container) return
      outlineContainerRef.current = container
      container.addEventListener('scroll', handleOutlineScroll, { passive: true })
      container.addEventListener('wheel', handleOutlineUserScroll, { passive: true })
      container.addEventListener('touchstart', handleOutlineUserScroll, { passive: true })
      container.addEventListener('pointerdown', handleOutlineUserScroll)
      container.addEventListener('keydown', handleOutlineUserScroll)
      // The document is shown at the top after every switch; avoid forcing a
      // synchronous layout of a large editor just to discover the first section.
      const firstId = outlineRef.current[0]?.id ?? ''
      setActiveOutlineId((current) => (current === firstId ? current : firstId))
    }, 0)
  }, [handleOutlineScroll, handleOutlineUserScroll, stopOutlineTracking])

  async function jumpToLine(lineNumber: number) {
    updatePendingLine(lineNumber)
    if (viewRef.current !== 'document') return
    await new Promise((resolve) => window.setTimeout(resolve, 0))
    for (let index = 0; index < 20; index += 1) {
      const editor = editorRef.current
      if (editor && (await editor.scrollToLine(lineNumber))) {
        updatePendingLine(null)
        return
      }
      await new Promise((resolve) => window.setTimeout(resolve, 120))
    }
    setError(`未定位到第 ${lineNumber} 行对应的块`)
  }

  async function loadDoc(
    targetPath = path,
    options: { forceNetwork?: boolean } = {},
  ) {
    const token = ++loadTokenRef.current
    outlineLockIdRef.current = null
    const previousPath = loadedPathRef.current
    const scopeChanged =
      loadedIsLinkedRef.current !== isLinked || loadedGroupIdRef.current !== groupId
    if (previousPath && (previousPath !== targetPath || scopeChanged)) {
      autosaveRef.current?.pause()
      if (isDocumentDirtyNow() && !conflictRef.current) {
        // Capture the latest export from the live editor before switching away.
        // The editor's debounced export can still be pending right after typing.
        try {
          const outcome = await flushActiveDocument()
          if (outcome === 'conflict') {
            toast.error('上一篇文档存在保存冲突，修改未保存。')
          } else if (outcome === 'error') {
            toast.error('上一篇文档保存失败，修改可能未保存。')
          }
        } catch {
          toast.error('上一篇文档保存失败，修改可能未保存。')
        }
      }
      autosaveRef.current?.clear()
      if (token !== loadTokenRef.current) return
    }
    if (!targetPath) {
      autosaveRef.current?.clear()
      editorUnmountFlushRef.current = null
      loadedPathRef.current = ''
      loadedIsLinkedRef.current = false
      loadedGroupIdRef.current = undefined
      loadedReadOnlyRef.current = false
      editSeqRef.current = 0
      contentRef.current = ''
      savedContentRef.current = ''
      baseHashRef.current = ''
      setContentState('')
      setSavedContent('')
      setError('')
      setHasSaved(false)
      setLoadedContentKey('')
      setEditorReadyKey('')
      setLoadedDocPath('')
      setLoadedDocGroupId(undefined)
      setWarnings([])
      setAttachments([])
      setAssetsPath('')
      editingRef.current = false
      setEditing(false)
      dirtyRef.current = false
      updatePendingLine(null)
      return
    }

    editorUnmountFlushRef.current = null
    perfMark('doc:load-start')
    updatePendingLine(lineParam)
    setLoading(true)
    setError('')
    setExternalChange(false)
    conflictRef.current = false
    setConflict(false)
    editingRef.current = false
    setEditing(false)
    setWarnings([])
    setAttachments([])
    setAssetsPath('')
    setAttachmentsOpen(false)
    window.clearTimeout(attachmentsTimerRef.current)

    const useCache = !options.forceNetwork && !scopeChanged
    const cached = useCache
      ? peekCachedDocContent(targetPath, groupId, DOC_CONTENT_TTL_MS)
      : null
    const loadContent = async (): Promise<FileContent> => {
      if (isLinked && groupId) {
        const linked = await linkedGroupsApi.readFile(groupId, targetPath)
        if (linked.kind !== 'markdown') throw new Error('文件不是 Markdown 文档')
        return {
          path: linked.path,
          content: linked.content,
          mtime_ns: linked.mtime_ns,
          size: linked.size,
          hash: linked.hash,
        }
      }
      return api.get<FileContent>(
        `/files/content?path=${encodeURIComponent(targetPath)}`,
      )
    }
    const dataPromise: Promise<FileContent> = cached
      ? Promise.resolve(cached)
      : loadCachedDocContent(
          targetPath,
          isLinked ? groupId : undefined,
          loadContent,
          {
            force: options.forceNetwork,
            maxAgeMs: DOC_CONTENT_TTL_MS,
          },
        )

    let success = false
    try {
      const data = await dataPromise
      if (token !== loadTokenRef.current) return
      if (previousPath && (previousPath !== targetPath || scopeChanged)) {
        loadedPathRef.current = ''
        editSeqRef.current = 0
      }
      contentRef.current = data.content
      savedContentRef.current = data.content
      baseHashRef.current = data.hash
      docBaseHashesRef.current.set(docIdentityKey(groupId, targetPath), data.hash)
      loadedPathRef.current = targetPath
      loadedIsLinkedRef.current = isLinked
      loadedGroupIdRef.current = groupId
      loadedReadOnlyRef.current = readOnlyRef.current
      editSeqRef.current = 0
      dirtyRef.current = false
      autosaveRef.current?.clear()
      setContentState(data.content)
      setSavedContent(data.content)
      setHasSaved(false)
      setLoadedContentKey(`${groupId ?? ''}:${targetPath}`)
      setLoadedDocPath(targetPath)
      setLoadedDocGroupId(groupId)
      perfMark('doc:content-ready')
      success = true
      void loadDocumentWarnings(targetPath)
      scheduleAttachments(targetPath)
    } catch (err) {
      if (token !== loadTokenRef.current) return
      if (previousPath && (previousPath !== targetPath || scopeChanged)) {
        loadedPathRef.current = ''
        editSeqRef.current = 0
      }
      setError(err instanceof Error ? err.message : '读取文件失败')
      contentRef.current = ''
      savedContentRef.current = ''
      baseHashRef.current = ''
      loadedPathRef.current = ''
      loadedIsLinkedRef.current = false
      loadedGroupIdRef.current = undefined
      loadedReadOnlyRef.current = false
      editSeqRef.current = 0
      dirtyRef.current = false
      autosaveRef.current?.clear()
      setContentState('')
      setSavedContent('')
      setHasSaved(false)
      setLoadedContentKey(`${groupId ?? ''}:${targetPath}`)
      setEditorReadyKey('')
      setLoadedDocPath(targetPath)
      setLoadedDocGroupId(groupId)
    } finally {
      if (token === loadTokenRef.current) setLoading(false)
    }

    if (success && lineParam) {
      await new Promise((resolve) => window.setTimeout(resolve, 0))
      if (token === loadTokenRef.current) void jumpToLine(lineParam)
    }
  }

  async function save(
    force = false,
    silent = false,
    useContent = false,
  ): Promise<AutosaveOutcome> {
    // Capture the document identity/state synchronously. A background flush for
    // an old document must not read refs after the next document has loaded.
    const startReadOnly = loadedReadOnlyRef.current
    const startIsLinked = loadedIsLinkedRef.current
    const startGroupId = loadedGroupIdRef.current
    const currentPath = loadedPathRef.current
    const startConflict = conflictRef.current
    const startBaseHash = baseHashRef.current
    const seqAtStart = editSeqRef.current
    const editingAtStart = editingRef.current
    const savedContentAtStart = savedContentRef.current
    if (startReadOnly) return 'skipped'
    if (!currentPath) return 'skipped'
    if (startConflict && !force) {
      if (!silent) setError('磁盘内容已被外部修改，自动保存已暂停。')
      return 'conflict'
    }

    let contentToSave = contentRef.current
    if (!useContent && viewRef.current === 'document' && editorRef.current) {
      try {
        const editor = editorRef.current
        const exported = await editor.exportMarkdown()
        const sameDocument =
          loadedIsLinkedRef.current === startIsLinked &&
          loadedGroupIdRef.current === startGroupId &&
          loadedPathRef.current === currentPath
        if (!sameDocument) return 'skipped'
        if (exported !== contentRef.current) updateContent(exported)
        contentToSave = exported
      } catch (err) {
        if (!silent) setError(err instanceof Error ? err.message : '保存失败')
        return 'error'
      }
    }

    if (!force && contentToSave === savedContentAtStart && !editingAtStart) {
      return 'skipped'
    }

    const documentKey = docIdentityKey(startGroupId, currentPath)
    const previous = saveChainsRef.current.get(documentKey)
    if (previous) {
      try {
        await previous
      } catch {
        // The previous attempt surfaces its own outcome; continue with this one.
      }
    }
    const sameDocumentNow =
      loadedIsLinkedRef.current === startIsLinked &&
      loadedGroupIdRef.current === startGroupId &&
      loadedPathRef.current === currentPath
    if (
      !force &&
      sameDocumentNow &&
      contentToSave === savedContentRef.current &&
      !editingRef.current
    ) {
      return 'skipped'
    }

    const baseHash = docBaseHashesRef.current.get(documentKey) ?? startBaseHash
    if (!silent) {
      setSaving(true)
      setError('')
    }
    const payload: { path: string; content: string; base_hash?: string } = {
      path: currentPath,
      content: contentToSave,
    }
    if (!force && baseHash) {
      payload.base_hash = baseHash
    }
    // The watcher may deliver our own write before this request resolves.
    ignoreSelfSaveUntilRef.current = Math.max(
      ignoreSelfSaveUntilRef.current,
      Date.now() + 2000,
    )

    const task = (async (): Promise<AutosaveOutcome> => {
      try {
        let data: FileContent
        if (startIsLinked && startGroupId) {
          const linked = await linkedGroupsApi.writeContent(startGroupId, payload)
          if (linked.kind !== 'markdown') throw new Error('文件不是 Markdown 文档')
          data = {
            path: linked.path,
            content: linked.content,
            mtime_ns: linked.mtime_ns,
            size: linked.size,
            hash: linked.hash,
          }
        } else {
          data = await api.put<FileContent>('/files/content', payload)
        }
        docBaseHashesRef.current.set(documentKey, data.hash)
        setCachedDocContent(currentPath, startGroupId, {
          path: data.path,
          content: contentToSave,
          mtime_ns: data.mtime_ns,
          size: data.size,
          hash: data.hash,
        })
        attachmentsCacheRef.current.delete(currentPath)
        const active =
          loadedPathRef.current === currentPath &&
          pathRef.current === currentPath &&
          loadedGroupIdRef.current === startGroupId &&
          loadedIsLinkedRef.current === startIsLinked
        if (active) {
          ignoreSelfSaveUntilRef.current = Date.now() + 2000
          const stillDirty =
            editSeqRef.current !== seqAtStart || contentRef.current !== contentToSave
          savedContentRef.current = contentToSave
          baseHashRef.current = data.hash
          setSavedContent(contentToSave)
          setExternalChange(false)
          conflictRef.current = false
          setConflict(false)
          setHasSaved(true)
          if (!silent) setError('')
          else
            setError((current) =>
              current === '自动保存失败，请手动保存（Ctrl/Cmd+S）' ? '' : current,
            )
          if (!stillDirty) {
            editingRef.current = false
            setEditing(false)
            autosaveRef.current?.clear()
          } else {
            editingRef.current = true
            autosaveRef.current?.resume()
          }
          dirtyRef.current = stillDirty || editingRef.current
          window.setTimeout(() => {
            if (
              pathRef.current !== currentPath ||
              loadedPathRef.current !== currentPath
            ) {
              return
            }
            void loadDocumentWarnings(currentPath)
            scheduleAttachments(currentPath)
          }, 600)
        }
        return 'saved'
      } catch (err) {
        const message = err instanceof Error ? err.message : '保存失败'
        const active =
          loadedPathRef.current === currentPath &&
          pathRef.current === currentPath &&
          loadedGroupIdRef.current === startGroupId &&
          loadedIsLinkedRef.current === startIsLinked
        if (!force && message.includes('changed on disk')) {
          if (active) {
            conflictRef.current = true
            setConflict(true)
            setExternalChange(false)
            setError('磁盘内容已被外部修改，自动保存已暂停。')
            autosaveRef.current?.pause()
          }
          return 'conflict'
        }
        if (active && !silent) setError(message)
        return 'error'
      } finally {
        if (!silent) setSaving(false)
      }
    })()
    saveChainsRef.current.set(documentKey, task)
    try {
      return await task
    } finally {
      if (saveChainsRef.current.get(documentKey) === task) {
        saveChainsRef.current.delete(documentKey)
      }
    }
  }
  saveRef.current = save

  /**
   * Export the live editor and persist the active document if it has pending
   * changes. Used before switching documents/views or renaming the current file
   * so edits made inside the editor's debounce window are not lost.
   */
  async function flushActiveDocument(): Promise<AutosaveOutcome> {
    if (!loadedPathRef.current) return 'skipped'
    if (readOnlyRef.current || conflictRef.current) return 'skipped'
    if (!isDocumentDirtyNow()) return 'skipped'

    const seqBeforeExport = editSeqRef.current
    let contentToSave = contentRef.current
    const pendingUnmountFlush = editorUnmountFlushRef.current
    const previousView = viewRef.current
    const previousEditor = editorRef.current
    if (pendingUnmountFlush) {
      editorUnmountFlushRef.current = null
      try {
        const exported = await pendingUnmountFlush
        if (typeof exported === 'string') contentToSave = exported
      } catch {
        // Fall through to the best-known content.
      }
    } else if (previousView === 'document' && previousEditor) {
      try {
        const exported = await previousEditor.exportMarkdown()
        if (typeof exported === 'string') contentToSave = exported
      } catch {
        // Keep the best-known content when a background export fails.
      }
    }
    contentRef.current = contentToSave
    const outcome = await saveRef.current(false, true, true)
    if (outcome === 'saved') {
      savedContentRef.current = contentToSave
      if (editSeqRef.current === seqBeforeExport) {
        editingRef.current = false
        dirtyRef.current = false
        setContentState(contentToSave)
        setSavedContent(contentToSave)
        setEditing(false)
      }
    }
    return outcome
  }
  flushActiveDocumentRef.current = flushActiveDocument

  function reloadFromConflict() {
    conflictRef.current = false
    setConflict(false)
    void loadDoc(path, { forceNetwork: true })
  }

  function onBlockSuiteUpdate(markdown: string) {
    if (readOnlyRef.current) return
    updateContent(markdown)
    scheduleMetaRefresh()
  }

  function onEditorChange() {
    if (readOnlyRef.current) return
    editSeqRef.current += 1
    if (!editingRef.current) {
      editingRef.current = true
      setEditing(true)
    }
    autosaveRef.current?.markDirty()
  }

  function onSourceChange(next: string) {
    if (readOnlyRef.current) return
    updateContent(next)
    editSeqRef.current += 1
    autosaveRef.current?.markDirty()
    scheduleMetaRefresh()
  }

  function onEditorEdit() {
    if (readOnlyRef.current) return
    if (!editingRef.current) {
      editingRef.current = true
      setEditing(true)
    }
  }

  function onEditorFlushMarkdown(markdown: string) {
    if (readOnlyRef.current || conflictRef.current || !loadedPathRef.current) return
    contentRef.current = markdown
    void saveRef.current(false, true, true).catch(() => {
      toast.error('文档保存失败，修改可能未保存。')
    })
  }

  function onEditorFlushStart(promise: Promise<string>) {
    editorUnmountFlushRef.current = promise
  }

  async function revealAttachment(target: string) {
    const name = target.split('/').pop() ?? target
    const confirmed = await confirmAction({
      title: '打开所在位置',
      message: `打开 ${name} 所在位置？`,
      confirmText: '打开',
    })
    if (!confirmed) return
    try {
      await api.post('/assets/reveal', { path: target })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '打开位置失败')
    }
  }

  function parentPath(pathValue: string): string {
    const index = pathValue.lastIndexOf('/')
    return index >= 0 ? pathValue.slice(0, index) : ''
  }

  async function confirmPrompt(value: string) {
    if (!renameOpen || !path) return
    if (!canManageFiles) return
    const normalized = normalizeEntryName(value, 'doc')
    if (normalized.error) {
      toast.error(normalized.error)
      return
    }
    const target = parentPath(path)
      ? `${parentPath(path)}/${normalized.name}`
      : normalized.name
    if (target === path) {
      setRenameOpen(false)
      return
    }
    setRenameOpen(false)

    try {
      const flushed = await flushActiveDocument()
      if (flushed === 'conflict' || flushed === 'error') {
        toast.error('当前文档保存失败，已取消重命名。')
        return
      }
      if (isLinked && groupId) {
        await linkedGroupsApi.renameFile(groupId, path, target)
        await useLinkedGroupsStore.getState().refreshGroup(groupId)
        navigate(linkedDocUrl(groupId, target))
      } else {
        await api.post('/files/rename', { from: path, to: target })
        await useTreeStore.getState().refresh()
        navigate(docPathToUrl(target))
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '重命名失败')
    }
  }

  async function copyCurrentPath() {
    if (!path || isLinked) return
    try {
      await copyVaultPath(path)
      toast.success('已复制路径')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '复制路径失败')
    }
  }

  async function exportCurrentDocument() {
    if (!path || isLinked) return
    try {
      const flushed = await flushActiveDocument()
      if (flushed === 'conflict' || flushed === 'error') {
        toast.error('当前文档保存失败，已取消导出。')
        return
      }
      await downloadVaultExport(path)
      toast.success('导出成功')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '导出失败')
    }
  }

  async function deleteCurrent() {
    if (!path || !canManageFiles) return
    const confirmed = await confirmAction({
      title: '删除文档',
      message: `删除 ${docDisplayName(path.split('/').pop() ?? path)}？此操作不可撤销。`,
      confirmText: '删除',
      danger: true,
    })
    if (!confirmed) return

    try {
      if (isLinked && groupId) {
        await linkedGroupsApi.deleteFile(groupId, path)
        await useLinkedGroupsStore.getState().refreshGroup(groupId)
      } else {
        await api.del(`/files?path=${encodeURIComponent(path)}`)
        await useTreeStore.getState().refresh()
      }
      autosaveRef.current?.clear()
      loadedPathRef.current = ''
      dirtyRef.current = false
      editingRef.current = false
      navigate('/doc')
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败')
    }
  }

  async function changeView(next: ViewMode) {
    if (isLinked && next === 'graph') return
    if (
      viewRef.current === 'document' &&
      next !== 'document' &&
      editorRef.current &&
      !readOnlyRef.current
    ) {
      try {
        const exported = await editorRef.current.exportMarkdown()
        if (typeof exported === 'string' && exported !== contentRef.current) {
          updateContent(exported)
        }
      } catch {
        // Keep the current source content if export fails; the editor stays as fallback.
      }
    }
    viewRef.current = next
    setView(next)
    setEditorReadyKey('')
    if (next === 'document') {
      window.setTimeout(() => {
        setupOutlineTracking()
        const line = pendingLineRef.current
        if (line) {
          updatePendingLine(null)
          void jumpToLine(line)
        }
      }, 0)
    } else {
      stopOutlineTracking()
    }
  }

  async function selectOutline(item: OutlineItem) {
    outlineLockIdRef.current = item.id
    setActiveOutlineId(item.id)
    await editorRef.current?.scrollToLine(item.line, 'start')
  }

  function openEditorReady() {
    outlineLockIdRef.current = null
    setupOutlineTracking()
    setEditorReadyKey(loadedContentKey)
    perfMark('doc:editor-ready')
    perfMeasure('doc:switch', 'doc:load-start', 'doc:editor-ready')
    perfMeasure('doc:content-load', 'doc:load-start', 'doc:content-ready')
  }

  // Path changes reload the document. Rapid clicks in the tree are coalesced
  // so only the final document builds a BlockSuite session.
  useEffect(() => {
    const now = performance.now()
    lastPathChangeRef.current = now
    const recentChanges = pathChangeHistoryRef.current.filter(
      (at) => now - at <= 500,
    )
    recentChanges.push(now)
    pathChangeHistoryRef.current = recentChanges
    window.clearTimeout(loadDelayRef.current)
    loadTokenRef.current += 1
    if (!path) {
      pathChangeHistoryRef.current = []
      void loadDoc('')
      return
    }
    const hasLoadedDocument = Boolean(loadedPathRef.current)
    const hasCachedContent = Boolean(
      peekCachedDocContent(path, groupId, DOC_CONTENT_TTL_MS),
    )
    const count = recentChanges.length
    // Only briefly coalesce true rapid-fire clicks. Cold opens must start
    // immediately so they can finish inside the interaction budget.
    const delay =
      !hasLoadedDocument || hasCachedContent
        ? 0
        : count >= 3
          ? 30
          : count === 2
            ? 16
            : 0
    if (delay > 0) {
      outlineLockIdRef.current = null
      setLoading(true)
      loadDelayRef.current = window.setTimeout(() => {
        void loadDoc(path)
      }, delay)
    } else {
      void loadDoc(path)
    }
    return () => window.clearTimeout(loadDelayRef.current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, groupId])

  useEffect(() => {
    if (isLinked && viewRef.current === 'graph') {
      viewRef.current = 'document'
      setView('document')
    }
  }, [isLinked])

  useEffect(() => {
    autosaveRef.current?.configure({
      enabled: autosaveEnabled,
      debounceMs: autosaveDebounceMs,
    })
  }, [autosaveEnabled, autosaveDebounceMs])

  useEffect(() => {
    if (!lineEffectMountedRef.current) {
      lineEffectMountedRef.current = true
      return
    }
    if (loading || !lineParam) return
    void jumpToLine(lineParam)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lineParam])

  const lastFileChanges = useEventsStore((state) => state.lastFileChanges)
  const processedFileChangesRef = useRef<unknown[] | null>(null)
  useEffect(() => {
    if (isLinked || lastFileChanges.length === 0) return
    if (processedFileChangesRef.current === lastFileChanges) return
    processedFileChangesRef.current = lastFileChanges
    const currentPath = pathRef.current
    let currentChange: { path: string; change: string } | null = null
    for (const change of lastFileChanges) {
      if (change.path === currentPath) currentChange = change
    }
    if (!currentChange || !currentPath) return
    // Our own save also triggers the watcher; never reload the editor for it.
    if (Date.now() < ignoreSelfSaveUntilRef.current) return
    if (conflictRef.current) return
    if (currentChange.change === 'deleted') {
      navigate('/doc')
      return
    }
    if (dirtyRef.current) {
      setExternalChange(true)
      autosaveRef.current?.pause()
    } else {
      void loadDoc(currentPath, { forceNetwork: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastFileChanges, isLinked, navigate])

  useEffect(() => {
    const items = outline
    if (!items.length) {
      outlineLockIdRef.current = null
      setActiveOutlineId('')
      return
    }
    if (
      outlineLockIdRef.current &&
      !items.some((item) => item.id === outlineLockIdRef.current)
    ) {
      outlineLockIdRef.current = null
    }
    setActiveOutlineId((current) =>
      items.some((item) => item.id === current) ? current : items[0]?.id ?? '',
    )
  }, [outline])

  useEffect(() => {
    const handleKeydown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void saveRef.current()
      }
    }
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!isDocumentDirtyNow()) return
      event.preventDefault()
      event.returnValue = ''
    }
    const flushAutosave = () => {
      void autosaveRef.current?.flush()
    }
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') flushAutosave()
    }
    const handleOnline = () => {
      autosaveRef.current?.retryNow()
    }
    window.addEventListener('keydown', handleKeydown)
    window.addEventListener('beforeunload', handleBeforeUnload)
    window.addEventListener('blur', flushAutosave)
    window.addEventListener('online', handleOnline)
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      window.removeEventListener('keydown', handleKeydown)
      window.removeEventListener('beforeunload', handleBeforeUnload)
      window.removeEventListener('blur', flushAutosave)
      window.removeEventListener('online', handleOnline)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [])

  useEffect(
    () => () => {
      if (
        viewRef.current !== 'document' &&
        (editingRef.current || contentRef.current !== savedContentRef.current) &&
        !conflictRef.current
      ) {
        void flushActiveDocumentRef.current().catch(() => undefined)
      }
      autosaveRef.current?.dispose()
      window.clearTimeout(metaTimerRef.current)
      window.clearTimeout(attachmentsTimerRef.current)
      window.clearTimeout(loadDelayRef.current)
      stopOutlineTracking()
    },
    [stopOutlineTracking],
  )

  if (!path) {
    return <DashboardContainer />
  }

  const renameInitial = docDisplayName(path.split('/').pop() ?? '')
  const editorPath = loadedDocPath || path
  const editorTitle = docDisplayName(editorPath.split('/').pop() ?? '')
  const currentDocKey = `${groupId ?? ''}:${path}`
  const outlineReady =
    view === 'document' &&
    Boolean(loadedContentKey) &&
    loadedContentKey === currentDocKey &&
    editorReadyKey === loadedContentKey

  let body: ReactNode = null
  if (view === 'document') {
    body = (
      <Suspense
        fallback={
          <div className="doc-editor-loading">
            <DocumentSkeleton label="正在加载编辑器…" />
          </div>
        }
      >
        <BlockSuiteEditorContainer
          ref={editorRef}
          markdown={content}
          path={editorPath}
          title={editorTitle}
          readOnly={readOnly}
          linkedGroupId={loadedDocGroupId}
          allowAssetUpload={canManageFiles}
          autofocus={!readOnly}
          switching={Boolean(loadedContentKey) && !outlineReady}
          onReady={openEditorReady}
          onEdit={onEditorEdit}
          onChange={onEditorChange}
          onUpdateMarkdown={onBlockSuiteUpdate}
          onFlushMarkdown={onEditorFlushMarkdown}
          onFlushStart={onEditorFlushStart}
        />
      </Suspense>
    )
  } else if (view === 'source') {
    body = <SourceEditor value={content} onChange={onSourceChange} readOnly={readOnly} />
  } else if (view === 'graph' && !isLinked) {
    body = (
      <Suspense fallback={null}>
        <GraphCanvasContainer scope="local" path={path} depth={0} />
      </Suspense>
    )
  }

  return (
    <>
      <DocumentView
        topbar={
          <DocumentTopbar
            view={view}
            title={displayTitle}
            dirty={dirty}
            saving={saving}
            conflict={conflict}
            hasSaved={hasSaved}
            hasAttachments={!isLinked && attachments.some((item) => item.referenced)}
            locked={documentLocked}
            canEditName={canManageFiles}
            canRename={canManageFiles}
            canDelete={canManageFiles}
            canCopyPath={!isLinked}
            canExport={!isLinked}
            showGraph={!isLinked}
            onChangeView={changeView}
            onEditName={() => setRenameOpen(true)}
            onRename={() => setRenameOpen(true)}
            onAttachments={openAttachments}
            onCopyPath={() => void copyCurrentPath()}
            onExport={() => void exportCurrentDocument()}
            onDelete={() => void deleteCurrent()}
          />
        }
        error={error}
        warnings={warnings}
        externalChange={externalChange}
        conflict={conflict}
        loading={loading && !loadedContentKey}
        view={view}
        body={body}
        outline={
          outlineReady ? (
            <DocumentOutline
              items={outline}
              activeId={activeOutlineId}
              onSelect={(item) => void selectOutline(item)}
            />
          ) : null
        }
        onJumpToLine={(line) => void jumpToLine(line)}
        onReload={() => void loadDoc(path)}
        onDismissExternalChange={() => {
          setExternalChange(false)
          if (!conflictRef.current) autosaveRef.current?.resume()
        }}
        onOverwrite={() => void save(true)}
        onReloadConflict={reloadFromConflict}
      />

      <AttachmentDialog
        open={attachmentsOpen}
        items={attachments}
        assetsPath={assetsPath}
        onClose={() => setAttachmentsOpen(false)}
        onReveal={(target) => void revealAttachment(target)}
      />

      <PromptDialog
        open={renameOpen}
        title="修改文件名"
        label="文件名"
        initial={renameInitial}
        confirmText="重命名"
        onConfirm={(value) => void confirmPrompt(value)}
        onCancel={() => setRenameOpen(false)}
      />
    </>
  )
}
