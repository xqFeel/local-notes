import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

export interface DropdownMenuProps {
  trigger: (state: { open: boolean; toggle: () => void }) => ReactNode
  children: (close: () => void) => ReactNode
  align?: 'start' | 'end'
  className?: string
  menuClassName?: string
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
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const handlePointer = (event: PointerEvent) => {
      if (rootRef.current && event.target instanceof Node && rootRef.current.contains(event.target)) {
        return
      }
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

  return (
    <div ref={rootRef} className={clsx('ui-dropdown', className)}>
      {trigger({ open, toggle: () => setOpen((value) => !value) })}
      {open ? (
        <div
          className={clsx('ui-dropdown-menu', `ui-dropdown-menu-${align}`, menuClassName)}
          onClick={(event) => event.stopPropagation()}
        >
          {children(() => setOpen(false))}
        </div>
      ) : null}
    </div>
  )
}
