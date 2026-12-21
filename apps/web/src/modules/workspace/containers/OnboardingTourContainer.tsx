import { useTreeStore } from '@/modules/tree'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import {
  OnboardingTourView,
  type OnboardingRect,
  type OnboardingStep,
} from '../components/OnboardingTourView'

const STORAGE_KEY = 'local-notes:onboarding:v1'

const STEPS: OnboardingStep[] = [
  {
    id: 'new',
    selector: '[data-tour="new"]',
    title: '新建第一篇文档',
    description: '点击左侧的「更多」按钮，开始创建你的第一篇文档。',
    placement: 'bottom',
    waitForAction: true,
    hint: '点击高亮的「更多」按钮继续',
  },
  {
    id: 'new-doc',
    selector: '[data-tour="new-doc"]',
    title: '选择新建文档',
    description: '在打开的菜单中选择「新建文档」。',
    placement: 'right',
    waitForAction: true,
    hint: '点击高亮的「新建文档」菜单项继续',
  },
  {
    id: 'create',
    selector: '[data-tour="prompt-input"]',
    title: '给文档起个名字',
    description: '输入文档名称，然后点击「创建」或按 Enter 键。',
    placement: 'right',
    waitForAction: true,
    hint: '创建文档后会自动进入下一步',
  },
  {
    id: 'editor',
    selector: '.doc-main',
    title: '开始写作',
    description: '文档已创建，这里就是你的编辑区，内容会自动保存。',
    placement: 'center',
    finish: true,
  },
]

function readDone(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'done'
  } catch {
    return false
  }
}

function writeDone(): void {
  try {
    localStorage.setItem(STORAGE_KEY, 'done')
  } catch {
    // Ignore storage failures.
  }
}

function flatten(nodes: ReturnType<typeof useTreeStore.getState>['nodes']): number {
  let count = 0
  for (const node of nodes) {
    if (node.type === 'dir') count += flatten(node.children ?? [])
    else count += 1
  }
  return count
}

function sameRect(a: OnboardingRect | null, b: OnboardingRect): boolean {
  return Boolean(
    a &&
      Math.abs(a.top - b.top) < 0.5 &&
      Math.abs(a.left - b.left) < 0.5 &&
      Math.abs(a.width - b.width) < 0.5 &&
      Math.abs(a.height - b.height) < 0.5,
  )
}

/** First-run guided tour shown only when the vault has no documents yet. */
export function OnboardingTourContainer() {
  const loaded = useTreeStore((state) => state.loaded)
  const nodes = useTreeStore((state) => state.nodes)
  const location = useLocation()
  const [active, setActive] = useState(false)
  const [stepIndex, setStepIndex] = useState(0)
  const [rect, setRect] = useState<OnboardingRect | null>(null)
  const checkedRef = useRef(false)
  const step = STEPS[stepIndex]

  useEffect(() => {
    if (!loaded || checkedRef.current) return
    checkedRef.current = true
    if (readDone()) return
    const isHome = location.pathname === '/doc' || location.pathname === '/doc/'
    if (flatten(nodes) === 0 && isHome) {
      setStepIndex(0)
      setActive(true)
    } else {
      writeDone()
    }
    // Only evaluate once when the tree first finishes loading.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded])

  const finish = useCallback(() => {
    writeDone()
    setActive(false)
    setRect(null)
  }, [])

  useEffect(() => {
    if (!active) return
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') finish()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [active, finish])

  useEffect(() => {
    if (!active) return
    if (step.id !== 'create') return
    const created =
      location.pathname.startsWith('/doc/') && location.pathname !== '/doc/'
    if (created) setStepIndex((value) => Math.min(value + 1, STEPS.length - 1))
  }, [active, location.pathname, step.id])

  useEffect(() => {
    if (!active) return
    if (step.id === 'create') return
    const handleClick = (event: MouseEvent) => {
      const target = event.target
      if (!(target instanceof Element) || !step.selector) return
      if (!target.closest(step.selector)) return
      if (stepIndex < STEPS.length - 1) setStepIndex(stepIndex + 1)
    }
    document.addEventListener('click', handleClick, true)
    return () => document.removeEventListener('click', handleClick, true)
  }, [active, step.selector, step.id, stepIndex])

  useEffect(() => {
    if (!active) return
    const update = () => {
      if (!step.selector) {
        setRect(null)
        return
      }
      const element = document.querySelector(step.selector)
      if (!(element instanceof HTMLElement)) {
        setRect(null)
        return
      }
      const box = element.getBoundingClientRect()
      if (box.width === 0 && box.height === 0) {
        setRect(null)
        return
      }
      const next: OnboardingRect = {
        top: box.top,
        left: box.left,
        width: box.width,
        height: box.height,
      }
      setRect((previous) => (sameRect(previous, next) ? previous : next))
    }
    update()
    const timer = window.setInterval(update, 140)
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [active, step.selector])

  if (!active) return null

  return (
    <OnboardingTourView
      step={step}
      index={stepIndex}
      total={STEPS.length}
      rect={rect}
      onNext={() => {
        if (stepIndex >= STEPS.length - 1) finish()
        else setStepIndex(stepIndex + 1)
      }}
      onPrev={() => setStepIndex((value) => Math.max(0, value - 1))}
      onSkip={finish}
      onFinish={finish}
    />
  )
}
