import clsx from 'clsx'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface DropdownMenuProps {
  trigger: (state: { open: boolean; toggle: () => void }) => ReactNode
  children: (close: () => void) => ReactNode
  align?: 'start' | 'end'
  className?: string
  menuClassName?: string
}

interface MenuPosition {
  top?: number
  bottom?: number
  left: number
}

const MENU_GAP = 6
const VIEWPORT_MARGIN = 8

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), Math.max(min, max))
}

/** Click-triggered popper menu with outside-click and Escape dismissal. */
export function DropdownMenu({
  trigger,
  children,
  align = 'end',
  className,
  menuClassName,
}: DropdownMenuProps) {
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<MenuPosition>({ top: 0, left: 0 })
  const rootRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  function measureAndPlace(menu: HTMLDivElement | null) {
    const root = rootRef.current
    if (!root) return
    const rootRect = root.getBoundingClientRect()
    const menuRect = menu?.getBoundingClientRect()
    const menuHeight = menuRect?.height ?? 0
    const menuWidth = menuRect?.width ?? 0
    const below = rootRect.bottom + MENU_GAP
    const fitsBelow = below + menuHeight <= window.innerHeight - VIEWPORT_MARGIN
    const spaceAbove = rootRect.top - MENU_GAP - VIEWPORT_MARGIN

    const next: MenuPosition = {
      left: clamp(
        align === 'end' ? rootRect.right - menuWidth : rootRect.left,
        VIEWPORT_MARGIN,
        window.innerWidth - menuWidth - VIEWPORT_MARGIN,
      ),
    }
    if (fitsBelow || below < window.innerHeight / 2 || spaceAbove < menuHeight) {
      next.top = below
    } else {
      next.bottom = window.innerHeight - rootRect.top + MENU_GAP
    }
    setPosition(next)
  }

  function toggle() {
    if (open) {
      setOpen(false)
      return
    }
    const root = rootRef.current
    if (root) {
      const rect = root.getBoundingClientRect()
      setPosition({
        top: rect.bottom + MENU_GAP,
        left: align === 'end' ? rect.right : rect.left,
      })
    }
    setOpen(true)
  }

  useLayoutEffect(() => {
    if (!open) return
    measureAndPlace(menuRef.current)
    const reposition = () => measureAndPlace(menuRef.current)
    window.addEventListener('resize', reposition)
    window.addEventListener('scroll', reposition, true)
    return () => {
      window.removeEventListener('resize', reposition)
      window.removeEventListener('scroll', reposition, true)
    }
    // align changes are handled by remeasuring on the next open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => {
    if (!open) return
    const handlePointer = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (rootRef.current?.contains(target) || menuRef.current?.contains(target)) return
      setOpen(false)
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', handlePointer, true)
    document.addEventListener('keydown', handleKey, true)
    return () => {
      document.removeEventListener('pointerdown', handlePointer, true)
      document.removeEventListener('keydown', handleKey, true)
    }
  }, [open])

  const close = () => setOpen(false)

  return (
    <div ref={rootRef} className={clsx('ui-dropdown', className)}>
      {trigger({ open, toggle })}
      {open
        ? createPortal(
            <div
              ref={menuRef}
              className={clsx('ui-dropdown-menu', `ui-dropdown-menu-${align}`, menuClassName)}
              style={position}
              onClick={(event) => event.stopPropagation()}
            >
              {children(close)}
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}
