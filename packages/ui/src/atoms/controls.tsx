import clsx from 'clsx'
import { forwardRef } from 'react'
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react'
import { SidebarToggleIcon } from './icons'
import { Tooltip } from './Tooltip'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
}

export function Button({ variant = 'secondary', className, type = 'button', ...props }: ButtonProps) {
  return <button type={type} className={clsx('ui-button', `ui-button-${variant}`, className)} {...props} />
}

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string
}

export function IconButton({
  label,
  className,
  type = 'button',
  title,
  ...props
}: IconButtonProps) {
  return (
    <Tooltip content={title ?? label}>
      <button
        type={type}
        aria-label={label}
        className={clsx('ui-icon-button', className)}
        {...props}
      />
    </Tooltip>
  )
}

export interface SidebarToggleButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  collapsed: boolean
}

export function SidebarToggleButton({
  collapsed,
  className,
  type = 'button',
  ...props
}: SidebarToggleButtonProps) {
  const label = collapsed ? '展开目录' : '收起目录'
  return (
    <Tooltip content={label}>
      <button
        type={type}
        aria-label={label}
        className={clsx('ui-sidebar-toggle', collapsed && 'is-collapsed', className)}
        {...props}
      >
        <SidebarToggleIcon collapsed={collapsed} />
      </button>
    </Tooltip>
  )
}

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className, ...props }, ref) {
    return <input ref={ref} className={clsx('ui-input', className)} {...props} />
  },
)

export interface KbdProps {
  children: ReactNode
}

export function Kbd({ children }: KbdProps) {
  return <kbd className="ui-kbd">{children}</kbd>
}

export type StatusTone = 'success' | 'danger' | 'warning' | 'muted' | 'accent' | 'dirty' | 'saving'

export interface StatusDotProps {
  tone: StatusTone
  className?: string
  title?: string
}

export function StatusDot({ tone, className, title }: StatusDotProps) {
  return (
    <span
      className={clsx('ui-status-dot', `ui-status-dot-${tone}`, className)}
      title={title}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    />
  )
}

export interface ChipProps {
  children: ReactNode
  className?: string
}

export function Chip({ children, className }: ChipProps) {
  return <span className={clsx('ui-chip', className)}>{children}</span>
}

export interface VisuallyHiddenProps {
  children: ReactNode
}

export function VisuallyHidden({ children }: VisuallyHiddenProps) {
  return <span className="sr-only">{children}</span>
}
