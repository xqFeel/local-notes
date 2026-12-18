import { useEffect, useRef, useState } from 'react'
import clsx from 'clsx'

export interface StartEllipsisProps {
  text: string
  className?: string
}

function measureText(context: CanvasRenderingContext2D, text: string): number {
  return context.measureText(text).width
}

function suffixByChars(text: string, count: number): string {
  const chars = Array.from(text)
  return chars.slice(Math.max(0, chars.length - count)).join('')
}

/**
 * Path label that keeps the end of the path visible and prepends an ellipsis
 * when the available width is too small. Width changes are observed so the
 * label stays accurate while the sidebar is resized or collapsed.
 */
export function StartEllipsis({ text, className }: StartEllipsisProps) {
  const containerRef = useRef<HTMLSpanElement>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [display, setDisplay] = useState(text)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    let frame = 0

    const recompute = () => {
      const width = container.clientWidth
      if (width <= 0) return
      if (!canvasRef.current) canvasRef.current = document.createElement('canvas')
      const context = canvasRef.current.getContext('2d')
      if (!context) {
        setDisplay(text)
        return
      }
      const style = window.getComputedStyle(container)
      context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
      if (measureText(context, text) <= width) {
        setDisplay(text)
        return
      }
      const chars = Array.from(text)
      let low = 0
      let high = chars.length
      while (low < high) {
        const mid = Math.ceil((low + high) / 2)
        const candidate = `…${suffixByChars(text, mid)}`
        if (measureText(context, candidate) <= width) low = mid
        else high = mid - 1
      }
      const next = `…${suffixByChars(text, low)}`
      setDisplay(next === '…' && width > 0 ? '…' : next)
    }

    const schedule = () => {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(recompute)
    }

    recompute()
    const observer = new ResizeObserver(schedule)
    observer.observe(container)
    window.addEventListener('resize', schedule)
    return () => {
      window.cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('resize', schedule)
    }
  }, [text])

  return (
    <span
      ref={containerRef}
      className={clsx('start-ellipsis', className)}
      title={text}
      aria-label={text}
    >
      <span className="start-ellipsis-text">{display}</span>
    </span>
  )
}
