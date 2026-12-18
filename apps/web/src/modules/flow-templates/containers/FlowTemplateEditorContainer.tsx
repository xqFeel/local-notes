import { ChevronLeftIcon, DocumentSkeleton, StatusDot, type StatusTone } from '@custom-notes/ui'
import { useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  ActivityCanvasContainer,
  useActivityStore,
  type ActivityCanvasHandle,
  type ActivityEdge,
  type ActivityFrame,
  type ActivityNode,
} from '@/modules/activity'
import { fetchFlowTemplate, updateFlowTemplate } from '../api/templates'
import '../flow-templates.css'

function snapshot() {
  const state = useActivityStore.getState()
  return {
    frames: state.frames,
    nodes: state.nodes,
    edges: state.edges,
    sequence: state.sequence,
  }
}

/** Route container for editing one template's canvas content. */
export function FlowTemplateEditorContainer() {
  const navigate = useNavigate()
  const params = useParams()
  const id = params.id ?? ''
  const canvasRef = useRef<ActivityCanvasHandle>(null)

  const [name, setName] = useState('')
  const [loading, setLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [hasSaved, setHasSaved] = useState(false)

  const dirtyRef = useRef(false)
  const savingRef = useRef(false)
  const loadedRef = useRef(false)
  const dirtyTimerRef = useRef<number | undefined>(undefined)
  const fitTimerRef = useRef<number | undefined>(undefined)

  useEffect(() => {
    let disposed = false
    let unsubscribe: (() => void) | undefined
    setLoading(true)
    setLoaded(false)
    setError('')
    setDirty(false)
    dirtyRef.current = false
    loadedRef.current = false

    const saveNow = async (force = false): Promise<boolean> => {
      if (!loadedRef.current || !id) return true
      if (!force && !dirtyRef.current) return true
      if (savingRef.current) return false
      const data = snapshot()
      dirtyRef.current = false
      setDirty(false)
      savingRef.current = true
      setSaving(true)
      try {
        await updateFlowTemplate(id, {
          frames: data.frames,
          nodes: data.nodes,
          edges: data.edges,
          sequence: data.sequence,
        })
        if (!disposed) {
          setHasSaved(true)
          setError('')
        }
        savingRef.current = false
        setSaving(false)
        if (dirtyRef.current && !disposed) {
          dirtyTimerRef.current = window.setTimeout(() => void saveNow(), 900)
        }
        return true
      } catch (err) {
        savingRef.current = false
        setSaving(false)
        if (!disposed) {
          dirtyRef.current = true
          setDirty(true)
          setError(err instanceof Error ? err.message : '保存模板失败')
        }
        return false
      }
    }

    async function load() {
      if (!id) {
        setLoading(false)
        setError('缺少模板 ID')
        return
      }
      try {
        const template = await fetchFlowTemplate(id)
        if (disposed) return
        setName(template.name)
        const repaired = useActivityStore.getState().hydrate({
          frames: template.frames as ActivityFrame[],
          nodes: template.nodes as ActivityNode[],
          edges: template.edges as ActivityEdge[],
          sequence: template.sequence ?? 0,
        })
        loadedRef.current = true
        setLoaded(true)
        setLoading(false)
        window.clearTimeout(fitTimerRef.current)
        fitTimerRef.current = window.setTimeout(() => {
          canvasRef.current?.fitAll()
        }, 120)
        unsubscribe = useActivityStore.subscribe((state, previous) => {
          if (disposed || !loadedRef.current) return
          if (state.version === previous.version) return
          dirtyRef.current = true
          setDirty(true)
          window.clearTimeout(dirtyTimerRef.current)
          dirtyTimerRef.current = window.setTimeout(() => void saveNow(), 900)
        })
        if (repaired) {
          dirtyRef.current = true
          setDirty(true)
          window.clearTimeout(dirtyTimerRef.current)
          dirtyTimerRef.current = window.setTimeout(() => void saveNow(), 900)
        }
      } catch (err) {
        if (disposed) return
        setLoading(false)
        setError(err instanceof Error ? err.message : '加载模板失败')
      }
    }

    void load()

    return () => {
      window.clearTimeout(dirtyTimerRef.current)
      window.clearTimeout(fitTimerRef.current)
      unsubscribe?.()
      if (loadedRef.current && dirtyRef.current) void saveNow(true)
      loadedRef.current = false
      disposed = true
    }
  }, [id])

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
          <button
            type="button"
            className="flow-topbar-back"
            onClick={() => navigate('/flow-templates')}
          >
            <ChevronLeftIcon />
            返回模板
          </button>
          <span className="doc-title">{name || '流程模板'}</span>
          <span className="flow-template-mode">模板编辑</span>
          <StatusDot tone={tone} className="doc-status-dot" title={statusLabel} />
        </div>
      </header>

      {error ? <p className="doc-error">{error}</p> : null}

      {loading ? (
        <div className="doc-empty">
          <DocumentSkeleton label="正在加载模板…" />
        </div>
      ) : !loaded ? (
        <div className="doc-empty flow-empty-error">
          <p>{error || '模板不存在'}</p>
        </div>
      ) : (
        <div className="doc-body">
          <div className="doc-main doc-activity-main">
            <ActivityCanvasContainer ref={canvasRef} />
          </div>
        </div>
      )}
    </section>
  )
}
