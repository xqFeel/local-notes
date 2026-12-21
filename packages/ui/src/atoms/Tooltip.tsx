import clsx from 'clsx'
import {
  cloneElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import type {
  FocusEvent as ReactFocusEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactElement,
  ReactNode,
  Ref,
} from 'react'
import { createPortal } from 'react-dom'

export type TooltipPlacement = 'top' | 'bottom' | 'left' | 'right'

export interface TooltipProps {
  content: ReactNode
  children: ReactElement
  placement?: TooltipPlacement
  delay?: number
  className?: string
}

interface TooltipPosition {
  top: number
  left: number
}

const VIEWPORT_MARGIN = 8
const GAP = 8

function assignRef(ref: Ref<unknown> | undefined, node: unknown) {
  if (typeof ref === 'function') {
    ref(node)
  } else if (ref && typeof ref === 'object' && 'current' in ref) {
    ;(ref as { current: unknown }).current = node
  }
}

/** Lightweight portal tooltip that replaces native `title` hints on controls. */
export function Tooltip({
  content,
  children,
  placement = 'top',
  delay = 320,
  className,
}: TooltipProps) {
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<TooltipPosition | null>(null)
  const anchorRef = useRef<HTMLElement | null>(null)
  const tooltipRef = useRef<HTMLDivElement | null>(null)
  const timerRef = useRef<number | undefined>(undefined)
  const tooltipId = useId()

  const childProps = children.props as Record<string, unknown>
  const childRef = (children as unknown as { ref?: Ref<HTMLElement> }).ref
  const childRefRef = useRef(childRef)
  childRefRef.current = childRef

  const setAnchorRef = useCallback((node: HTMLElement | null) => {
    anchorRef.current = node
    assignRef(childRefRef.current, node)
  }, [])

  const clearTimer = useCallback(() => {
    if (timerRef.current !== undefined) {
      window.clearTimeout(timerRef.current)
      timerRef.current = undefined
    }
  }, [])

  const show = useCallback(
    (immediate = false) => {
      if (!content) return
      clearTimer()
      if (immediate) {
        setOpen(true)
        return
      }
      timerRef.current = window.setTimeout(() => setOpen(true), delay)
    },
    [clearTimer, content, delay],
  )

  const hide = useCallback(() => {
    clearTimer()
    setOpen(false)
  }, [clearTimer])

  useEffect(() => () => clearTimer(), [clearTimer])

  const updatePosition = useCallback(() => {
    const anchor = anchorRef.current
    const tooltip = tooltipRef.current
    if (!anchor || !tooltip) return
    const anchorRect = anchor.getBoundingClientRect()
    const tooltipRect = tooltip.getBoundingClientRect()
    const width = tooltipRect.width
    const height = tooltipRect.height

    let top = 0
    let left = 0
    if (placement === 'top') {
      top = anchorRect.top - height - GAP
      left = anchorRect.left + (anchorRect.width - width) / 2
      if (top < VIEWPORT_MARGIN) top = anchorRect.bottom + GAP
    } else if (placement === 'bottom') {
      top = anchorRect.bottom + GAP
      left = anchorRect.left + (anchorRect.width - width) / 2
      if (top + height > window.innerHeight - VIEWPORT_MARGIN) {
        top = anchorRect.top - height - GAP
      }
    } else if (placement === 'left') {
      top = anchorRect.top + (anchorRect.height - height) / 2
      left = anchorRect.left - width - GAP
      if (left < VIEWPORT_MARGIN) left = anchorRect.right + GAP
    } else {
      top = anchorRect.top + (anchorRect.height - height) / 2
      left = anchorRect.right + GAP
      if (left + width > window.innerWidth - VIEWPORT_MARGIN) {
        left = anchorRect.left - width - GAP
      }
    }

    const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN)
    const maxTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN)
    setPosition({
      top: Math.min(Math.max(top, VIEWPORT_MARGIN), maxTop),
      left: Math.min(Math.max(left, VIEWPORT_MARGIN), maxLeft),
    })
  }, [placement])

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null)
      return
    }
    updatePosition()
    const handleReposition = () => updatePosition()
    window.addEventListener('resize', handleReposition)
    window.addEventListener('scroll', handleReposition, true)
    return () => {
      window.removeEventListener('resize', handleReposition)
      window.removeEventListener('scroll', handleReposition, true)
    }
  }, [open, content, updatePosition])

  if (!content) return children

  const mergedProps: Record<string, unknown> = {
    ...childProps,
    ref: setAnchorRef,
    'aria-describedby': open
      ? [childProps['aria-describedby'], tooltipId].filter(Boolean).join(' ')
      : childProps['aria-describedby'],
    onMouseEnter: (event: ReactMouseEvent) => {
      ;(childProps.onMouseEnter as ((event: ReactMouseEvent) => void) | undefined)?.(event)
      show()
    },
    onMouseLeave: (event: ReactMouseEvent) => {
      ;(childProps.onMouseLeave as ((event: ReactMouseEvent) => void) | undefined)?.(event)
      hide()
    },
    onFocus: (event: ReactFocusEvent) => {
      ;(childProps.onFocus as ((event: ReactFocusEvent) => void) | undefined)?.(event)
      show(true)
    },
    onBlur: (event: ReactFocusEvent) => {
      ;(childProps.onBlur as ((event: ReactFocusEvent) => void) | undefined)?.(event)
      hide()
    },
    onPointerDown: (event: ReactPointerEvent) => {
      ;(childProps.onPointerDown as ((event: ReactPointerEvent) => void) | undefined)?.(event)
      hide()
    },
  }

  return (
    <>
      {cloneElement(children as ReactElement<Record<string, unknown>>, mergedProps)}
      {open
        ? createPortal(
            <div
              ref={tooltipRef}
              id={tooltipId}
              role="tooltip"
              className={clsx('ui-tooltip', className)}
              style={{
                top: position?.top ?? -9999,
                left: position?.left ?? -9999,
                visibility: position ? 'visible' : 'hidden',
              }}
            >
              {content}
            </div>,
            document.body,
          )
        : null}
    </>
  )
}
