import { useEffect, useId, useRef, type ReactNode } from 'react'
import type { Store } from '../state/store'

interface SliderProps {
  store: Store
  label: string
  value: number
  min: number
  max: number
  /** Arrow-key step. Page Up and Page Down move ten steps. */
  step?: number
  format: (v: number) => string
  /** `dragged` is false for key presses, which must be able to step off a snap. */
  onChange: (v: number, dragged: boolean) => void
  ends?: [string, string]
}

/** A slider whose whole drag is one undo step. It has no typed input (UI-1). */
export function Slider({ store, label, value, min, max, step = 1, format, onChange, ends }: SliderProps) {
  const id = useId()
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    // React's onChange fires on every move. The native change event marks the end of a drag.
    const el = ref.current!
    const end = () => store.end()
    el.addEventListener('change', end)
    return () => el.removeEventListener('change', end)
  }, [store])
  const fixed = min >= max
  return (
    <div className="slider">
      <label htmlFor={id}>{label}</label>
      <output htmlFor={id}>{format(value)}</output>
      <input
        ref={ref} id={id} type="range" min={min} max={max} step="any" value={value} disabled={fixed}
        aria-valuetext={format(value)}
        onChange={(e) => {
          store.begin()
          const v = Number(e.target.value)
          onChange(v <= min || v >= max ? v : Math.round(v / step) * step, true)
        }}
        onKeyDown={(e) => {
          const by = { ArrowRight: step, ArrowUp: step, ArrowLeft: -step, ArrowDown: -step, PageUp: step * 10, PageDown: -step * 10 }[e.key]
          const to = by !== undefined ? value + by : e.key === 'Home' ? min : e.key === 'End' ? max : undefined
          if (to === undefined || e.altKey || e.ctrlKey || e.metaKey) return
          e.preventDefault()
          onChange(Math.min(max, Math.max(min, to)), false)
        }}
      />
      {ends && <div className="ends" aria-hidden="true"><span>{ends[0]}</span><span>{ends[1]}</span></div>}
    </div>
  )
}

/** Stays focusable when unavailable, so its reason can be reached and read. */
export function Button({ children, reason, onClick, className = '', showReason = false, ...rest }: {
  children: ReactNode
  reason?: string | null
  onClick: (e: React.MouseEvent) => void
  className?: string
  showReason?: boolean
  'aria-label'?: string
  'aria-pressed'?: boolean
}) {
  const id = useId()
  return (
    <>
      <button
        type="button" className={`button ${className}`} title={reason ?? undefined} {...rest}
        aria-disabled={reason ? true : undefined} aria-describedby={reason ? id : undefined}
        onClick={(e) => { if (!reason) onClick(e) }}
      >{children}</button>
      {reason && <span id={id} className={showReason ? 'reason' : 'sr-only'}>{reason}</span>}
    </>
  )
}
