import { useLayoutEffect, useRef, useState } from 'react'

export interface OnboardingStep {
  id: string
  selector?: string
  title: string
  description: string
  placement?: 'top' | 'bottom' | 'left' | 'right' | 'center'
  waitForAction?: boolean
  hint?: string
  finish?: boolean
}

export interface OnboardingRect {
  top: number
  left: number
  width: number
  height: number
}

export interface OnboardingTourViewProps {
  step: OnboardingStep
  index: number
  total: number
  rect: OnboardingRect | null
  onNext: () => void
  onPrev: () => void
  onSkip: () => void
  onFinish: () => void
}

const MARGIN = 12
const GAP = 14

/** Spotlight overlay + step popover for the first-run guided tour. */
export function OnboardingTourView({
  step,
  index,
  total,
  rect,
  onNext,
  onPrev,
  onSkip,
  onFinish,
}: OnboardingTourViewProps) {
  const popoverRef = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null)

  useLayoutEffect(() => {
    const popover = popoverRef.current
    if (!popover) return
    const width = popover.offsetWidth
    const height = popover.offsetHeight
    const viewportWidth = window.innerWidth
    const viewportHeight = window.innerHeight

    if (!rect || step.placement === 'center') {
      setPosition({
        top: Math.max(MARGIN, (viewportHeight - height) / 2),
        left: Math.max(MARGIN, (viewportWidth - width) / 2),
      })
      return
    }

    let top = 0
    let left = 0
    const placement = step.placement ?? 'bottom'
    const canRight = rect.left + rect.width + GAP + width <= viewportWidth - MARGIN
    const canLeft = rect.left - GAP - width >= MARGIN
    const canBottom = rect.top + rect.height + GAP + height <= viewportHeight - MARGIN
    const canTop = rect.top - GAP - height >= MARGIN

    if (placement === 'right' && canRight) {
      left = rect.left + rect.width + GAP
      top = rect.top + (rect.height - height) / 2
    } else if (placement === 'left' && canLeft) {
      left = rect.left - GAP - width
      top = rect.top + (rect.height - height) / 2
    } else if (placement === 'top' && canTop) {
      top = rect.top - GAP - height
      left = rect.left + (rect.width - width) / 2
    } else if (canBottom) {
      top = rect.top + rect.height + GAP
      left = rect.left + (rect.width - width) / 2
    } else if (canTop) {
      top = rect.top - GAP - height
      left = rect.left + (rect.width - width) / 2
    } else if (canRight) {
      left = rect.left + rect.width + GAP
      top = rect.top + (rect.height - height) / 2
    } else {
      left = rect.left + (rect.width - width) / 2
      top = rect.top + rect.height + GAP
    }

    setPosition({
      top: Math.min(Math.max(top, MARGIN), Math.max(MARGIN, viewportHeight - height - MARGIN)),
      left: Math.min(Math.max(left, MARGIN), Math.max(MARGIN, viewportWidth - width - MARGIN)),
    })
  }, [rect, step.placement, step.id, index])

  return (
    <div className="onboarding-layer" aria-live="polite">
      {rect ? (
        <>
          <div
            className="onboarding-spotlight"
            style={{
              top: `${rect.top}px`,
              left: `${rect.left}px`,
              width: `${rect.width}px`,
              height: `${rect.height}px`,
            }}
          />
          <div
            className="onboarding-blocker"
            aria-hidden="true"
            style={{ top: 0, left: 0, right: 0, height: `${Math.max(0, rect.top)}px` }}
          />
          <div
            className="onboarding-blocker"
            aria-hidden="true"
            style={{ top: `${rect.top + rect.height}px`, left: 0, right: 0, bottom: 0 }}
          />
          <div
            className="onboarding-blocker"
            aria-hidden="true"
            style={{
              top: `${rect.top}px`,
              left: 0,
              width: `${Math.max(0, rect.left)}px`,
              height: `${rect.height}px`,
            }}
          />
          <div
            className="onboarding-blocker"
            aria-hidden="true"
            style={{
              top: `${rect.top}px`,
              left: `${rect.left + rect.width}px`,
              right: 0,
              height: `${rect.height}px`,
            }}
          />
        </>
      ) : (
        <div className="onboarding-backdrop" />
      )}

      <div
        ref={popoverRef}
        className="onboarding-popover"
        role="dialog"
        aria-label={step.title}
        style={{
          top: `${position?.top ?? -9999}px`,
          left: `${position?.left ?? -9999}px`,
          visibility: position ? 'visible' : 'hidden',
        }}
      >
        <span className="onboarding-step-count">
          {index + 1} / {total}
        </span>
        <h2>{step.title}</h2>
        <p>{step.description}</p>
        {step.waitForAction && step.hint ? (
          <p className="onboarding-hint">{step.hint}</p>
        ) : null}
        <div className="onboarding-actions">
          <button type="button" className="onboarding-skip" onClick={onSkip}>
            跳过引导
          </button>
          <span className="onboarding-actions-spacer" />
          {index > 0 ? (
            <button type="button" className="onboarding-prev" onClick={onPrev}>
              上一步
            </button>
          ) : null}
          {step.finish ? (
            <button type="button" className="onboarding-next" onClick={onFinish}>
              完成
            </button>
          ) : (
            <button type="button" className="onboarding-next" onClick={onNext}>
              下一步
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
