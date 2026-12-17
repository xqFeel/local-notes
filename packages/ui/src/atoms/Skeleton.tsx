import clsx from 'clsx'
import type { CSSProperties } from 'react'

export interface SkeletonProps {
  width?: string | number
  height?: string | number
  radius?: string
  className?: string
  style?: CSSProperties
}

/** Shimmering placeholder used while a view or panel is loading. */
export function Skeleton({ width, height, radius, className, style }: SkeletonProps) {
  return (
    <span
      className={clsx('ui-skeleton', className)}
      aria-hidden="true"
      style={{
        width,
        height,
        borderRadius: radius,
        ...style,
      }}
    />
  )
}
