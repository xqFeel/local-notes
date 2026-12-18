import {
  api,
  docPathToUrl,
  normalizeEntryName,
  routePathFromParam,
} from '@local-notes/shared'
import type { EditorHandle, OutlinePosition } from '@/modules/editor'
import type { OutlineItem } from '@local-notes/editor'
import { extractOutline, setFrontmatterTitle, splitFrontmatter } from '@local-notes/editor'
import { DocumentSkeleton, PromptDialog } from '@local-notes/ui'
import {
  lazy,
  Suspense,
  useCallback,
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
import { useTreeStore } from '@/modules/tree'
import { useWorkspaceShell } from '@/modules/workspace'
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
  const workspace = useWorkspaceShell()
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
  const canEditContent = !isLinked || linkedPermission === 'edit' || linkedPermission === 'full'
  const readOnly = !canEditContent
  const canManageFiles = !isLinked || linkedPermission === 'full'

  const lineParam = useMemo(() => {
    const raw = searchParams.get('line')
    if (!raw) return null
    const parsed = Number(raw)
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : null
  }, [searchParams])

  const [content, setContentState] = useState('')
  const [savedContent, setSavedContent] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [warnings, setWarnings] = useState<DocWarning[]>([])
  const [attachments, setAttachments] = useState<AttachmentItem[]>([])
  const [assetsPath, setAssetsPath] = useState('')
  const [attachmentsOpen, setAttachmentsOpen] = useState(false)
  const [externalChange, setExternalChange] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [hasSaved, setHasSaved] = useState(false)
  const [editing, setEditing] = useState(false)
  const [view, setView] = useState<ViewMode>('document')
  const [prompt, setPrompt] = useState<'title' | 'rename' | null>(null)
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
  const savingRef = useRef(false)
  const savePromiseRef = useRef<Promise<AutosaveOutcome> | null>(null)
  const dirtyRef = useRef(false)
  const saveRef = useRef<
    (force?: boolean, silent?: boolean, useContent?: boolean) => Promise<AutosaveOutcome>
  >(async () => 'skipped')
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

  const noticeTimerRef = useRef<number | undefined>(undefined)
  const metaTimerRef = useRef<number | undefined>(undefined)
  const loadTokenRef = useRef(0)
  const loadDelayRef = useRef<number | undefined>(undefined)
  const lastPathChangeRef = useRef(0)
  const lineEffectMountedRef = useRef(false)

  const outline = useMemo<OutlineItem[]>(
    () => extractOutline(content).filter((item) => item.level <= 3),
    [content],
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

  const displayTitle = useMemo(
    () =>
      splitFrontmatter(content).title ||
      title.replace(/\.(md|markdown)$/i, ''),
    [content, title],
  )
  const displayTitleRef = useRef(displayTitle)
  displayTitleRef.current = displayTitle

  async function loadDocumentMeta(targetPath = path) {
    if (!targetPath) {
      setWarnings([])
      setAttachments([])
      setAssetsPath('')
      return
    }
    if (isLinked) {
      setWarnings([])
      setAttachments([])
      setAssetsPath('')
      return
    }
    const [metaResult, attachmentsResult] = await Promise.allSettled([
      api.get<{ warnings?: DocWarning[] }>(
        `/docs/by-path?path=${encodeURIComponent(targetPath)}`,
      ),
      api.get<{
        assets_path: string
        items: AttachmentItem[]
      }>(`/docs/attachments?path=${encodeURIComponent(targetPath)}`),
    ])
    if (pathRef.current !== targetPath) return
    if (metaResult.status === 'fulfilled') {
      setWarnings(metaResult.value.warnings ?? [])
    } else {
      setWarnings([])
    }
    if (attachmentsResult.status === 'fulfilled') {
      setAttachments(attachmentsResult.value.items)
      setAssetsPath(attachmentsResult.value.assets_path)
    } else {
      setAttachments([])
      setAssetsPath('')
    }
  }

  function scheduleMetaRefresh() {
    window.clearTimeout(metaTimerRef.current)
    metaTimerRef.current = window.setTimeout(() => {
      void loadDocumentMeta(pathRef.current)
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
      syncOutlineRef.current()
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

  async function loadDoc(targetPath = path) {
    outlineLockIdRef.current = null
    const previousPath = loadedPathRef.current
    const scopeChanged =
      loadedIsLinkedRef.current !== isLinked || loadedGroupIdRef.current !== groupId
    if (previousPath && (previousPath !== targetPath || scopeChanged)) {
      autosaveRef.current?.pause()
      if (dirtyRef.current && !conflictRef.current) {
        // Flush the previous document against its own scope (group/vault)
        // before switching to another path or reference group.
        await saveRef.current(false, true, true)
      }
      autosaveRef.current?.clear()
      loadedPathRef.current = ''
      editSeqRef.current = 0
    }
    if (!targetPath) {
      autosaveRef.current?.clear()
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
      editingRef.current = false
      setEditing(false)
      dirtyRef.current = false
      updatePendingLine(null)
      return
    }

    const token = ++loadTokenRef.current
    updatePendingLine(lineParam)
    setLoading(true)
    setError('')
    setExternalChange(false)
    conflictRef.current = false
    setConflict(false)
    editingRef.current = false
    setEditing(false)
    let success = false
    try {
      let data: FileContent
      if (isLinked && groupId) {
        const linked = await linkedGroupsApi.readFile(groupId, targetPath)
        if (linked.kind !== 'markdown') throw new Error('文件不是 Markdown 文档')
        data = {
          path: linked.path,
          content: linked.content,
          mtime_ns: linked.mtime_ns,
          size: linked.size,
          hash: linked.hash,
        }
      } else {
        data = await api.get<FileContent>(
          `/files/content?path=${encodeURIComponent(targetPath)}`,
        )
      }
      if (token !== loadTokenRef.current) return
      contentRef.current = data.content
      savedContentRef.current = data.content
      baseHashRef.current = data.hash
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
      success = true
      void loadDocumentMeta(targetPath)
    } catch (err) {
      if (token !== loadTokenRef.current) return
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
    if (savingRef.current && savePromiseRef.current) {
      await savePromiseRef.current
    }
    if (loadedReadOnlyRef.current) return 'skipped'
    const startIsLinked = loadedIsLinkedRef.current
    const startGroupId = loadedGroupIdRef.current
    const currentPath = loadedPathRef.current
    if (!currentPath) return 'skipped'
    if (conflictRef.current && !force) {
      if (!silent) setError('磁盘内容已被外部修改，自动保存已暂停。')
      return 'conflict'
    }

    const seqAtStart = editSeqRef.current
    let contentToSave = contentRef.current
    if (!useContent && viewRef.current === 'document' && editorRef.current) {
      try {
        const exported = await editorRef.current.exportMarkdown()
        if (loadedPathRef.current !== currentPath) return 'skipped'
        if (exported !== contentRef.current) updateContent(exported)
        contentToSave = exported
      } catch (err) {
        if (!silent) setError(err instanceof Error ? err.message : '保存失败')
        return 'error'
      }
    }

    if (!force && contentToSave === savedContentRef.current && !editingRef.current) {
      return 'skipped'
    }

    savingRef.current = true
    if (!silent) {
      setSaving(true)
      setError('')
    }
    const payload: { path: string; content: string; base_hash?: string } = {
      path: currentPath,
      content: contentToSave,
    }
    if (!force && baseHashRef.current) {
      payload.base_hash = baseHashRef.current
    }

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
        ignoreSelfSaveUntilRef.current = Date.now() + 2000
        const active =
          loadedPathRef.current === currentPath &&
          pathRef.current === currentPath &&
          loadedGroupIdRef.current === startGroupId &&
          loadedIsLinkedRef.current === startIsLinked
        if (active) {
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
          if (!silent) {
            window.setTimeout(() => {
              void loadDocumentMeta(pathRef.current)
            }, 600)
          }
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
        savingRef.current = false
        if (!silent) setSaving(false)
      }
    })()
    savePromiseRef.current = task
    try {
      return await task
    } finally {
      if (savePromiseRef.current === task) savePromiseRef.current = null
    }
  }
  saveRef.current = save

  function reloadFromConflict() {
    conflictRef.current = false
    setConflict(false)
    void loadDoc(path)
  }

  function showNotice(message: string) {
    setNotice(message)
    window.clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = window.setTimeout(() => setNotice(''), 3000)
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
    const mode = prompt
    if (!mode || !path) return

    if (mode === 'title') {
      if (readOnlyRef.current) {
        setPrompt(null)
        return
      }
      setPrompt(null)
      const next = value.trim()
      if (!next || next === displayTitle) return
      updateContent(setFrontmatterTitle(contentRef.current, next))
      if (!conflictRef.current) await save(false, false, true)
      return
    }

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
      setPrompt(null)
      return
    }
    setPrompt(null)

    try {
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

  async function deleteCurrent() {
    if (!path || !canManageFiles) return
    const confirmed = await confirmAction({
      title: '删除文档',
      message: `删除 ${path.split('/').pop() ?? path}？此操作不可撤销。`,
      confirmText: '删除',
      danger: true,
    })
    if (!confirmed) return

    try {
      if (isLinked && groupId) {
        await linkedGroupsApi.deleteFile(groupId, path)
        await useLinkedGroupsStore.getState().refreshGroup(groupId)
        navigate('/doc')
      } else {
        await api.del(`/files?path=${encodeURIComponent(path)}`)
        await useTreeStore.getState().refresh()
        navigate('/doc')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败')
    }
  }

  function changeView(next: ViewMode) {
    if (isLinked && next === 'graph') return
    viewRef.current = next
    setView(next)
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

  async function downloadCurrent() {
    let markdown = contentRef.current
    if (viewRef.current === 'document' && editorRef.current) {
      markdown = await editorRef.current.exportMarkdown()
      updateContent(markdown)
    }
    const name = (displayTitleRef.current || 'note').replace(/[\\/:*?"<>|]/g, '-').trim()
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${name || 'note'}.md`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
    showNotice('已下载 Markdown')
  }

  async function selectOutline(item: OutlineItem) {
    outlineLockIdRef.current = item.id
    setActiveOutlineId(item.id)
    await editorRef.current?.scrollToLine(item.line, 'start')
  }

  function openEditorReady() {
    outlineLockIdRef.current = null
    setupOutlineTracking()
  }

  // Path changes reload the document. Rapid clicks in the tree are coalesced
  // so only the final document builds a BlockSuite session.
  useEffect(() => {
    const now = performance.now()
    const elapsed = now - lastPathChangeRef.current
    lastPathChangeRef.current = now
    window.clearTimeout(loadDelayRef.current)
    loadTokenRef.current += 1
    if (!path) {
      void loadDoc('')
      return
    }
    if (loadedPathRef.current && elapsed < 250) {
      outlineLockIdRef.current = null
      setLoading(true)
      loadDelayRef.current = window.setTimeout(() => {
        void loadDoc(path)
      }, 140)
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

  const version = useEventsStore((state) => state.version)
  const lastEvent = useEventsStore((state) => state.lastEvent)
  useEffect(() => {
    if (isLinked) return
    if (!lastEvent || lastEvent.type !== 'file.changed' || lastEvent.path !== path) return
    // Our own save also triggers the watcher; never reload the editor for it.
    if (Date.now() < ignoreSelfSaveUntilRef.current) return
    if (conflictRef.current) return
    if (lastEvent.change === 'deleted') {
      navigate('/doc')
      return
    }
    if (dirtyRef.current) {
      setExternalChange(true)
      autosaveRef.current?.pause()
    } else {
      void loadDoc(path)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, lastEvent, path])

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
      if (!dirtyRef.current) return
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
      autosaveRef.current?.dispose()
      window.clearTimeout(noticeTimerRef.current)
      window.clearTimeout(metaTimerRef.current)
      window.clearTimeout(loadDelayRef.current)
      stopOutlineTracking()
    },
    [stopOutlineTracking],
  )

  if (!path) {
    return <DashboardContainer />
  }

  const promptTitle = prompt === 'title' ? '修改标题' : '修改文件名'
  const promptLabel = prompt === 'title' ? '标题' : '文件名'
  const promptInitial = prompt === 'title' ? displayTitle : (path.split('/').pop() ?? '')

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
          key={`${groupId ?? 'vault'}:${path}`}
          ref={editorRef}
          markdown={content}
          path={path}
          title={displayTitle}
          readOnly={readOnly}
          linkedGroupId={groupId}
          allowAssetUpload={canManageFiles}
          autofocus={!readOnly}
          onReady={openEditorReady}
          onEdit={onEditorEdit}
          onChange={onEditorChange}
          onUpdateMarkdown={onBlockSuiteUpdate}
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
            sidebarCollapsed={workspace.sidebarCollapsed}
            onToggleSidebar={workspace.toggleSidebar}
            dirty={dirty}
            saving={saving}
            conflict={conflict}
            hasSaved={hasSaved}
            canDownload={Boolean(path)}
            hasAttachments={!isLinked && attachments.some((item) => item.referenced)}
            canEditTitle={canEditContent}
            canRename={canManageFiles}
            canDelete={canManageFiles}
            showGraph={!isLinked}
            onChangeView={changeView}
            onEditTitle={() => setPrompt('title')}
            onDownload={() => void downloadCurrent()}
            onRename={() => setPrompt('rename')}
            onAttachments={() => setAttachmentsOpen(true)}
            onDelete={() => void deleteCurrent()}
          />
        }
        error={error}
        notice={notice}
        warnings={warnings}
        externalChange={externalChange}
        conflict={conflict}
        loading={loading}
        view={view}
        body={body}
        outline={
          <DocumentOutline
            items={outline}
            activeId={activeOutlineId}
            onSelect={(item) => void selectOutline(item)}
          />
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
        open={Boolean(prompt)}
        title={promptTitle}
        label={promptLabel}
        initial={promptInitial}
        confirmText={prompt === 'title' ? '保存' : '重命名'}
        onConfirm={(value) => void confirmPrompt(value)}
        onCancel={() => setPrompt(null)}
      />
    </>
  )
}
