import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { formatLength, parseEntry, type Unit } from '../core/measure'
import type { Store } from '../state/store'
import { Icon } from './icons'

interface SliderProps {
  store: Store
  label: string
  value: number
  min: number
  max: number
  /** Arrow-key step. Page Up and Page Down move ten steps. */
  step?: number
  format: (v: number) => string
  /** What a typed number means. */
  unit: Unit | '°'
  /** `dragged` is false for key presses, which must be able to step off a snap. */
  onChange: (v: number, dragged: boolean) => void
  ends?: [string, string]
}

/** A slider whose whole drag is one undo step. Its number can be clicked to type an exact value. */
export function Slider({ store, label, value, min, max, step = 1, format, unit, onChange, ends }: SliderProps) {
  const id = useId()
  const ref = useRef<HTMLInputElement>(null)
  const dragging = useRef(false)
  useEffect(() => {
    // A range returned to its starting value can finish without a native change event.
    const el = ref.current!
    const end = () => {
      if (!dragging.current) return
      dragging.current = false
      store.end()
    }
    el.addEventListener('change', end)
    el.addEventListener('lostpointercapture', end)
    el.addEventListener('blur', end)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    window.addEventListener('blur', end)
    return () => {
      el.removeEventListener('change', end)
      el.removeEventListener('lostpointercapture', end)
      el.removeEventListener('blur', end)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      window.removeEventListener('blur', end)
      end()
    }
  }, [store])
  const fixed = min >= max
  return (
    <div className="slider">
      <label htmlFor={id}>{label}</label>
      {fixed
        ? <output htmlFor={id}>{format(value)}</output>
        : <Entry label={label} value={value} format={format} unit={unit} ends={ends} onEnter={(v) => { store.end(); onChange(Math.min(max, Math.max(min, v)), false) }} />}
      <input
        ref={ref} id={id} type="range" min={min} max={max} step="any" value={value} disabled={fixed}
        aria-valuetext={format(value)}
        onChange={(e) => {
          dragging.current = true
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

/** A value that turns into a text field when clicked. Enter or leaving it applies the number, and Escape cancels. */
function Entry({ label, value, format, unit, ends, onEnter }: Pick<SliderProps, 'label' | 'value' | 'format' | 'unit' | 'ends'> & { onEnter: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null)
  const [bad, setBad] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const byMouse = useRef(false)
  const refocus = useRef(false)
  const start = unit === '°' ? String(value) : formatLength(value, unit).split(' ')[0]
  useEffect(() => {
    if (text !== null || !refocus.current) return
    refocus.current = false
    // After the mouse, the scene takes the keys again, as with every other control.
    const next = byMouse.current ? document.querySelector<HTMLElement>('.scene') : button.current
    next?.focus({ preventScroll: true })
  }, [text])

  if (text === null) {
    return (
      <button
        ref={button} type="button" className="value" data-keeps-focus aria-label={`${format(value)}, type ${label.toLowerCase()}`}
        title={`Click to type a value.${ends ? ` Negative is ${ends[0].toLowerCase()}.` : ''}`}
        onClick={(e) => { byMouse.current = e.detail > 0; setBad(false); setText(start) }}
      >{format(value)}</button>
    )
  }
  const typed = parseEntry(text, unit)
  const apply = () => { if (typed !== null && text !== start) onEnter(typed) }
  const close = () => { refocus.current = true; setText(null) }
  return (
    <span className="entry">
      <input
        type="text" autoFocus autoComplete="off" spellCheck={false} aria-label={`${label}, ${{ in: 'inches', cm: 'centimeters', '°': 'degrees' }[unit]}`}
        aria-invalid={bad} title={bad ? 'Type a number.' : undefined} value={text}
        onFocus={(e) => e.target.select()}
        onChange={(e) => { setText(e.target.value); setBad(false) }}
        onBlur={() => { if (!refocus.current) { apply(); setText(null) } }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return
          e.preventDefault()
          e.stopPropagation()
          if (e.key === 'Enter') {
            if (typed === null) { setBad(true); return }
            apply()
          }
          close()
        }}
      />
      <span aria-hidden="true">{unit}</span>
    </span>
  )
}

/** Stays focusable when unavailable, so its reason can be reached and read. */
export function Button({ children, reason, onClick, className = '', showReason = false, tip, ...rest }: {
  children: ReactNode
  reason?: string | null
  onClick: () => void
  className?: string
  showReason?: boolean
  /** Name and optional shortcut shown on hover or keyboard focus. Icon buttons need one. */
  tip?: [string, string?]
  'aria-label'?: string
  'aria-pressed'?: boolean
}) {
  const id = useId()
  return (
    <>
      <button
        type="button" className={`button ${className}`} title={tip ? undefined : reason ?? undefined} {...rest}
        aria-disabled={reason ? true : undefined} aria-describedby={reason ? id : undefined}
        onClick={() => { if (!reason) onClick() }}
      >
        {children}
        {tip && <span className="tip" aria-hidden="true">{reason ?? tip[0]}{!reason && tip[1] && <kbd>{tip[1]}</kbd>}</span>}
      </button>
      {reason && <span id={id} className={showReason ? 'reason' : 'sr-only'}>{reason}</span>}
    </>
  )
}

/** A button that opens a small list of actions under it. Escape or a click elsewhere closes it. */
export function Menu({ label, icon, items }: {
  label: string
  icon: ReactNode
  items: { name: string; reason?: string | null; onClick: () => void }[]
}) {
  const id = useId()
  const button = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const el = list.current!
    const place = (e: Event) => {
      const opening = (e as ToggleEvent).newState === 'open'
      setOpen(opening)
      if (!opening) return
      const r = button.current!.getBoundingClientRect()
      el.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - 200))}px`
      el.style.top = `${r.bottom + 14}px`
    }
    el.addEventListener('beforetoggle', place)
    const close = () => el.hidePopover()
    window.addEventListener('resize', close)
    return () => { el.removeEventListener('beforetoggle', place); window.removeEventListener('resize', close) }
  }, [])
  return (
    <>
      <button ref={button} type="button" className="field menu-button" popoverTarget={id} aria-expanded={open}>{icon}{label}<Icon name="chevron" /></button>
      <div ref={list} id={id} popover="auto" className="menu" role="group" aria-label={label}>
        {items.map((i) => <Button key={i.name} className="menu-item" reason={i.reason} onClick={() => { list.current!.hidePopover(); i.onClick() }}>{i.name}</Button>)}
      </div>
    </>
  )
}

/** One titled block of a drawer. */
export function Group({ title, children, id }: { title: ReactNode; children?: ReactNode; id?: string }) {
  return <section className="block"><h2 id={id} tabIndex={id ? -1 : undefined}>{title}</h2>{children}</section>
}
