import { useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'

const MIN_WIDTH = 200
const STORAGE_KEY = 'custom-notes:sidebar'

interface SidebarState {
  width: number
  maxWidth: number
  collapsed: boolean
}

function defaultMaxWidth(): number {
  return Math.min(320, Math.max(240, Math.round(window.innerWidth * 0.22)))
}

function readSidebarState(): SidebarState {
  const fallback: SidebarState = {
    width: defaultMaxWidth(),
    maxWidth: defaultMaxWidth(),
    collapsed: false,
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<SidebarState>
    const maxWidth = Math.max(MIN_WIDTH, Number(parsed.maxWidth) || fallback.maxWidth)
    const width = parsed.collapsed
      ? 0
      : Math.min(maxWidth, Math.max(MIN_WIDTH, Number(parsed.width) || maxWidth))
    return { width, maxWidth, collapsed: Boolean(parsed.collapsed) }
  } catch {
    return fallback
  }
}

/** Sidebar width, collapse state and pointer-resize persistence. */
export function useSidebarState() {
  const initialRef = useRef<SidebarState | null>(null)
  if (!initialRef.current) initialRef.current = readSidebarState()
  const initial = initialRef.current

  const [maxWidth, setMaxWidth] = useState(initial.maxWidth)
  const [width, setWidthState] = useState(initial.width)
  const lastExpandedWidth = useRef(initial.width || initial.maxWidth)
  const stopResize = useRef<(() => void) | null>(null)
  const collapsed = width === 0

  const collapse = useCallback(() => {
    lastExpandedWidth.current = width || lastExpandedWidth.current
    setWidthState(0)
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          width: lastExpandedWidth.current,
          maxWidth,
          collapsed: true,
        }),
      )
    } catch {
      // Ignore storage failures.
    }
  }, [width, maxWidth])

  const expand = useCallback(() => {
    const next = lastExpandedWidth.current || maxWidth
    setWidthState(next)
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ width: next, maxWidth, collapsed: false }),
      )
    } catch {
      // Ignore storage failures.
    }
  }, [maxWidth])

  const resetWidth = useCallback(() => {
    const nextMax = defaultMaxWidth()
    setMaxWidth(nextMax)
    const clamped = Math.min(nextMax, Math.max(MIN_WIDTH, nextMax))
    setWidthState(clamped)
    lastExpandedWidth.current = clamped
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ width: clamped, maxWidth: nextMax, collapsed: false }),
      )
    } catch {
      // Ignore storage failures.
    }
  }, [])

  const resizeBy = useCallback(
    (delta: number) => {
      setWidthState(() => {
        const next = Math.min(maxWidth, Math.max(MIN_WIDTH, (width || lastExpandedWidth.current) + delta))
        lastExpandedWidth.current = next
        try {
          localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({ width: next, maxWidth, collapsed: false }),
          )
        } catch {
          // Ignore storage failures.
        }
        return next
      })
    },
    [width, maxWidth],
  )

  const startResize = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return
      event.preventDefault()
      const startX = event.clientX
      const startWidth = width || lastExpandedWidth.current
      const move = (moveEvent: PointerEvent) => {
        const next = Math.min(
          maxWidth,
          Math.max(MIN_WIDTH, startWidth + moveEvent.clientX - startX),
        )
        setWidthState(next)
        lastExpandedWidth.current = next
      }
      const stop = () => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', stop)
        stopResize.current = null
        try {
          localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify({
              width: lastExpandedWidth.current,
              maxWidth,
              collapsed: false,
            }),
          )
        } catch {
          // Ignore storage failures.
        }
      }
      stopResize.current?.()
      stopResize.current = stop
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', stop)
    },
    [width, maxWidth],
  )

  useEffect(
    () => () => {
      stopResize.current?.()
    },
    [],
  )

  return {
    width,
    expandedWidth: lastExpandedWidth.current,
    maxWidth,
    minWidth: MIN_WIDTH,
    collapsed,
    collapse,
    expand,
    resetWidth,
    resizeBy,
    startResize,
  }
}
