import type { OutlineItem } from '@local-notes/shared'
import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, FocusEvent, PointerEvent } from 'react'

export interface DocumentOutlineProps {
  items: OutlineItem[]
  activeId: string
  onSelect: (item: OutlineItem) => void
}

const OUTLINE_TICK_PITCH = 26
const OUTLINE_MAX_TICKS = 18

function outlineScrollTarget(index: number, count: number): number {
  const slots = Math.min(OUTLINE_MAX_TICKS, count)
  const maxScroll = Math.max(0, (count - slots) * OUTLINE_TICK_PITCH)
  const anchorSlot = Math.floor((slots - 1) / 2)
  return Math.max(
    0,
    Math.min(maxScroll, (index - anchorSlot) * OUTLINE_TICK_PITCH),
  )
}

/**
 * Soft layered fade over the first/last ticks. Alpha rises across three tick
 * slots with slightly eased stops so the outer edge stays readable instead of
 * turning into a hard band or disappearing completely.
 */
function buildOutlineMask(slots: number, clearTop: boolean, clearBottom: boolean): string {
  if (slots <= 1 || (clearTop && clearBottom)) return 'none'
  const fade = Math.min(3, Math.floor(slots / 2))
  if (fade <= 0) return 'none'
  const height = slots * OUTLINE_TICK_PITCH
  const boundaries = fade === 3 ? [0.3, 0.52, 0.76, 1] : fade === 2 ? [0.3, 0.62, 1] : [0.35, 1]
  const stops: string[] = []
  const add = (alpha: number, position: number) => {
    stops.push(`rgba(0, 0, 0, ${alpha}) ${position}px`)
  }

  if (!clearTop) {
    for (let layer = 0; layer <= fade; layer += 1) {
      add(boundaries[layer], layer * OUTLINE_TICK_PITCH)
    }
  } else {
    add(1, 0)
  }

  const bottomStart = clearBottom ? height : height - fade * OUTLINE_TICK_PITCH
  add(1, bottomStart)

  if (!clearBottom) {
    for (let layer = fade - 1; layer >= 0; layer -= 1) {
      add(
        boundaries[layer],
        height - layer * OUTLINE_TICK_PITCH,
      )
    }
  } else {
    add(1, height)
  }

  return `linear-gradient(to bottom, ${stops.join(', ')})`
}

/** Presentational right-edge heading ticks with hover summary card. */
export function DocumentOutline({ items, activeId, onSelect }: DocumentOutlineProps) {
  const asideRef = useRef<HTMLElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const audioRef = useRef<AudioContext | null>(null)
  const tickBufferRef = useRef<AudioBuffer | null>(null)
  const wheelEnergyRef = useRef({
    energy: 0,
    lastAt: 0,
    accum: 0,
    direction: 0 as 0 | 1 | -1,
  })
  const energyTimerRef = useRef<number | undefined>(undefined)
  const listRafRef = useRef<number | null>(null)
  const currentIndexRef = useRef(0)
  const itemsRef = useRef(items)
  const onSelectRef = useRef(onSelect)
  const [hovered, setHovered] = useState<OutlineItem | null>(null)
  const [cardTop, setCardTop] = useState(0)

  itemsRef.current = items
  onSelectRef.current = onSelect

  const activeIndex = items.findIndex((item) => item.id === activeId)

  function playTick(strength: number) {
    try {
      const AudioCtor =
        window.AudioContext ??
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!AudioCtor) return

      let context = audioRef.current
      if (!context) {
        context = new AudioCtor()
        audioRef.current = context
      }
      if (context.state === 'suspended') void context.resume()

      let buffer = tickBufferRef.current
      if (!buffer) {
        const length = Math.max(1, Math.floor(context.sampleRate * 0.06))
        buffer = context.createBuffer(1, length, context.sampleRate)
        const samples = buffer.getChannelData(0)
        for (let index = 0; index < length; index += 1) {
          const decay = 1 - index / length
          samples[index] = (Math.random() * 2 - 1) * decay * decay
        }
        tickBufferRef.current = buffer
      }

      const time = context.currentTime
      const duration = 0.016 + strength * 0.034
      const peak = 0.008 + Math.pow(strength, 1.5) * 0.052

      const source = context.createBufferSource()
      source.buffer = buffer
      source.playbackRate.value = 1.02 - strength * 0.2 + Math.random() * 0.05
      const filter = context.createBiquadFilter()
      filter.type = 'bandpass'
      filter.frequency.value = 3300 - strength * 1500 + Math.random() * 220
      filter.Q.value = 3.5 + strength * 5.5
      const gain = context.createGain()
      gain.gain.setValueAtTime(0.0001, time)
      gain.gain.exponentialRampToValueAtTime(
        peak,
        time + 0.0018 + (1 - strength) * 0.0012,
      )
      gain.gain.exponentialRampToValueAtTime(0.0001, time + duration)
      source.connect(filter)
      filter.connect(gain)
      gain.connect(context.destination)
      source.start(time)
      source.stop(time + duration + 0.01)

      if (strength > 0.28) {
        const body = context.createOscillator()
        body.type = 'triangle'
        body.frequency.setValueAtTime(205 - strength * 55, time)
        const bodyGain = context.createGain()
        bodyGain.gain.setValueAtTime(0.0001, time)
        bodyGain.gain.exponentialRampToValueAtTime(
          Math.max(0.001, (strength - 0.25) * 0.022),
          time + 0.004,
        )
        bodyGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.055)
        body.connect(bodyGain)
        bodyGain.connect(context.destination)
        body.start(time)
        body.stop(time + 0.07)
      }
    } catch {
      // Audio is an optional interaction detail.
    }
  }

  function setOutlineEnergy(strength: number) {
    const aside = asideRef.current
    if (!aside) return
    aside.style.setProperty('--outline-energy', strength.toFixed(3))
    window.clearTimeout(energyTimerRef.current)
    energyTimerRef.current = window.setTimeout(() => {
      asideRef.current?.style.setProperty('--outline-energy', '0')
    }, 180)
  }

  function handleWheel(rawDeltaY: number, deltaMode: number) {
    const raw = Math.abs(rawDeltaY)
    if (!raw) return
    const magnitude = deltaMode === 1 ? raw * 16 : deltaMode === 2 ? raw * 400 : raw
    const direction: 1 | -1 = rawDeltaY > 0 ? 1 : -1
    const now = performance.now()
    const state = wheelEnergyRef.current
    const gap = now - state.lastAt
    if (gap > 160 || state.direction !== direction) {
      state.energy = 0
      state.accum = 0
    }
    state.lastAt = now
    state.direction = direction

    const decayed = state.energy * Math.exp(-gap / 130)
    state.energy = decayed * 0.75 + Math.min(magnitude, 400) * 0.55

    // Trackpads emit many tiny deltas; accumulate them into a single notch.
    if (magnitude < 35) {
      state.accum += magnitude
      if (state.accum < 45) return
      state.accum = 0
    }

    const list = itemsRef.current
    if (!list.length) return
    const steps = Math.max(1, Math.min(8, Math.round(state.energy / 60)))
    const strength = Math.max(0.15, Math.min(1, Math.pow(state.energy / 170, 0.58)))
    const base = Math.max(0, Math.min(list.length - 1, currentIndexRef.current))
    const target = Math.max(0, Math.min(list.length - 1, base + direction * steps))
    if (target === base) return

    currentIndexRef.current = target
    onSelectRef.current(list[target])
    playTick(strength)
    setOutlineEnergy(strength)
  }

  function showCard(item: OutlineItem, event: PointerEvent<HTMLButtonElement> | FocusEvent<HTMLButtonElement>) {
    const aside = asideRef.current
    const target = event.currentTarget
    if (!aside) return
    const asideRect = aside.getBoundingClientRect()
    const targetRect = target.getBoundingClientRect()
    setCardTop(targetRect.top - asideRect.top + targetRect.height / 2)
    setHovered(item)
  }

  function hideCard() {
    setHovered(null)
  }

  useEffect(() => {
    if (activeIndex >= 0) currentIndexRef.current = activeIndex
  }, [activeIndex])

  useEffect(() => {
    const aside = asideRef.current
    if (!aside) return
    const handleNativeWheel = (event: WheelEvent) => {
      event.preventDefault()
      handleWheel(event.deltaY, event.deltaMode)
    }
    aside.addEventListener('wheel', handleNativeWheel, { passive: false })
    return () => aside.removeEventListener('wheel', handleNativeWheel)
    // handleWheel reads latest items/selection through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length])

  useEffect(
    () => () => {
      window.clearTimeout(energyTimerRef.current)
      if (listRafRef.current !== null) cancelAnimationFrame(listRafRef.current)
      listRafRef.current = null
      const context = audioRef.current
      audioRef.current = null
      tickBufferRef.current = null
      if (context) void context.close().catch(() => undefined)
    },
    [],
  )

  useEffect(() => {
    const list = listRef.current
    if (!list) return
    const index = items.findIndex((item) => item.id === activeId)
    if (index < 0) return
    const target = outlineScrollTarget(index, items.length)
    if (listRafRef.current !== null) {
      cancelAnimationFrame(listRafRef.current)
      listRafRef.current = null
    }
    const start = list.scrollTop
    const delta = target - start
    if (Math.abs(delta) < 1) {
      list.scrollTop = target
      return
    }
    const duration = Math.max(
      220,
      Math.min(560, 220 + Math.sqrt(Math.abs(delta)) * 18),
    )
    const startedAt = performance.now()
    const easeInOut = (value: number) =>
      value < 0.5
        ? 4 * value * value * value
        : 1 - Math.pow(-2 * value + 2, 3) / 2
    const tick = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / duration)
      list.scrollTop = start + delta * easeInOut(progress)
      if (progress < 1) {
        listRafRef.current = requestAnimationFrame(tick)
      } else {
        listRafRef.current = null
      }
    }
    listRafRef.current = requestAnimationFrame(tick)
  }, [activeId, items])

  if (!items.length) return null

  const visibleSlots = Math.min(OUTLINE_MAX_TICKS, items.length)
  const listHeight = visibleSlots * OUTLINE_TICK_PITCH
  const activeScrollTop =
    activeIndex >= 0 ? outlineScrollTarget(activeIndex, items.length) : 0
  const activeSlot = activeIndex >= 0 ? activeIndex - activeScrollTop / OUTLINE_TICK_PITCH : -1
  const fadeZone = listHeight * 0.16
  const clearTopMask = activeSlot >= 0 && activeSlot * OUTLINE_TICK_PITCH < fadeZone
  const clearBottomMask =
    activeSlot >= 0 &&
    (visibleSlots - activeSlot - 1) * OUTLINE_TICK_PITCH < fadeZone
  const maskImage = buildOutlineMask(visibleSlots, clearTopMask, clearBottomMask)
  const listStyle: CSSProperties = {
    height: `${listHeight}px`,
    maskImage,
    WebkitMaskImage: maskImage,
  }

  return (
    <aside ref={asideRef} className="doc-outline" aria-label="文档目录">
      <span className="outline-rail" aria-hidden="true" />
      <div ref={listRef} className="outline-list" style={listStyle}>
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            className={clsx('outline-tick', `level-${item.level}`, item.id === activeId && 'active')}
            title={item.title}
            aria-label={item.title}
            aria-current={item.id === activeId ? 'location' : undefined}
            onClick={() => onSelect(item)}
            onPointerEnter={(event) => showCard(item, event)}
            onPointerLeave={hideCard}
            onFocus={(event) => showCard(item, event)}
            onBlur={hideCard}
          />
        ))}
      </div>

      {hovered ? (
        <div className="outline-card" style={{ top: `${cardTop}px` }} role="tooltip">
          <span className="outline-card-level">H{hovered.level}</span>
          <strong>{hovered.title}</strong>
          {hovered.summary ? <p>{hovered.summary}</p> : null}
        </div>
      ) : null}
    </aside>
  )
}
