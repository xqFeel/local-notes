import { api } from '@custom-notes/shared'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { docPathToUrl } from '@custom-notes/shared'
import { DocumentCardPopoverView } from '../components/DocumentCardPopoverView'
import '../doc-preview.css'

interface DocumentCardData {
  title?: string
  excerpt?: string
  path?: string
  note_id?: string | null
}

export interface DocumentCardPopoverContainerProps {
  open: boolean
  x: number
  y: number
  refId?: string
  path?: string
  title?: string
  onClose: () => void
}

/** Container: fetches document metadata and manages card positioning/dismissal. */
export function DocumentCardPopoverContainer({
  open,
  x,
  y,
  refId = '',
  path = '',
  title: fallbackTitle = '',
  onClose,
}: DocumentCardPopoverContainerProps) {
  const navigate = useNavigate()
  const cardRef = useRef<HTMLElement>(null)
  const [data, setData] = useState<DocumentCardData | null>(null)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const [left, setLeft] = useState(0)
  const [top, setTop] = useState(0)

  const title = data?.title || fallbackTitle || '未命名文档'
  const excerpt = data?.excerpt?.trim() || '暂无摘要'
  const canOpen = Boolean(data?.path || path)

  const place = useCallback(() => {
    const width = cardRef.current?.offsetWidth ?? 340
    const height = cardRef.current?.offsetHeight ?? 180
    const margin = 12
    setLeft(
      Math.min(
        Math.max(margin, x + 12),
        Math.max(margin, window.innerWidth - width - margin),
      ),
    )
    setTop(
      Math.min(
        Math.max(margin, y + 12),
        Math.max(margin, window.innerHeight - height - margin),
      ),
    )
  }, [x, y])
  const placeRef = useRef(place)
  placeRef.current = place

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setData(null)
    setFailed(false)
    setLoading(Boolean(refId || path))
    async function load() {
      try {
        if (refId) {
          const result = await api.get<DocumentCardData>(
            `/docs/by-ref?ref=${encodeURIComponent(refId)}`,
          )
          if (!cancelled) setData(result)
        } else if (path) {
          const result = await api.get<DocumentCardData>(
            `/docs/by-path?path=${encodeURIComponent(path)}`,
          )
          if (!cancelled) setData(result)
        }
      } catch {
        if (!cancelled) setFailed(true)
      } finally {
        if (!cancelled) {
          setLoading(false)
          window.requestAnimationFrame(() => placeRef.current())
        }
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [open, refId, path])

  useLayoutEffect(() => {
    if (open) place()
  }, [open, x, y, place, data])

  useEffect(() => {
    if (!open) return
    const handleOutside = (event: PointerEvent) => {
      if (
        cardRef.current &&
        event.target instanceof Node &&
        cardRef.current.contains(event.target)
      ) {
        return
      }
      onClose()
    }
    const handleKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('pointerdown', handleOutside, true)
    document.addEventListener('keydown', handleKeydown, true)
    return () => {
      document.removeEventListener('pointerdown', handleOutside, true)
      document.removeEventListener('keydown', handleKeydown, true)
    }
  }, [open, onClose])

  function openDocument() {
    const target = data?.path || path
    if (!target) return
    onClose()
    navigate(docPathToUrl(target))
  }

  const displayExcerpt = loading ? '加载中…' : failed ? '无法加载文档' : excerpt

  return (
    <DocumentCardPopoverView
      open={open}
      x={left}
      y={top}
      title={title}
      excerpt={displayExcerpt}
      canOpen={canOpen}
      onOpen={openDocument}
      cardRef={cardRef}
    />
  )
}
