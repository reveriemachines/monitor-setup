import { useEffect, useRef, useState } from 'react'
import { findMonitor, specOf } from '../core/geometry'
import { standWarningText, type Warning } from '../core/overlap'
import { useAppState, type Store } from '../state/store'

const nameOf = (store: Store, uid: number) => {
  const { monitors } = store.get().layout
  const m = findMonitor(store.get().layout, uid)
  return m ? `${specOf(store.catalog, m).name} (${monitors.indexOf(m) + 1})` : ''
}
const warningKey = (w: Warning) => (w.kind === 'overlap' ? `o${w.a}-${w.b}` : `s${w.uid}${w.side}`)
const warningText = (store: Store, w: Warning) =>
  w.kind === 'overlap' ? `${nameOf(store, w.a)} and ${nameOf(store, w.b)} overlap.` : `${nameOf(store, w.uid)}: ${standWarningText(w)}`

export function WarningList({ store, onOpen }: { store: Store; onOpen: (uids: number[]) => void }) {
  useAppState(store)
  const { warnings } = store.derived()
  return (
    <section aria-label="Warnings">
      <h2 id="warnings" tabIndex={-1}>Warnings{warnings.length > 0 && ` (${warnings.length})`}</h2>
      {warnings.length ? (
        <ul className="warnings">
          {warnings.map((w) => (
            <li key={warningKey(w)}>
              <button type="button" onClick={() => {
                store.select(w.kind === 'overlap' ? w.a : w.uid)
                onOpen(w.kind === 'overlap' ? [w.a, w.b] : [w.uid])
              }}><span aria-hidden="true">⚠</span> {warningText(store, w)}</button>
            </li>
          ))}
        </ul>
      ) : <p className="empty">None.</p>}
    </section>
  )
}

/** Stays visible while a monitor is selected (UI-4). */
export function WarningCount({ store }: { store: Store }) {
  const n = store.derived().warnings.length
  if (!n) return null
  return (
    <button type="button" className="warning-count" onClick={() => {
      store.select(null)
      requestAnimationFrame(() => document.getElementById('warnings')?.focus())
    }}><span aria-hidden="true">⚠</span> {n} {n === 1 ? 'warning' : 'warnings'}</button>
  )
}

/** Reads new warnings to screen readers once things settle, not on every step of a drag (KEY-3). */
export function WarningAnnouncer({ store }: { store: Store }) {
  const { layout } = useAppState(store)
  const known = useRef(new Set<string>())
  const [text, setText] = useState('')
  useEffect(() => {
    const t = setTimeout(() => {
      const { warnings } = store.derived()
      const fresh = warnings.filter((w) => !known.current.has(warningKey(w)))
      known.current = new Set(warnings.map(warningKey))
      if (fresh.length) setText(`Warning: ${fresh.map((w) => warningText(store, w)).join(' ')}`)
      else if (!warnings.length) setText('')
    }, 400)
    return () => clearTimeout(t)
  }, [store, layout])
  return <div className="sr-only" role="status" aria-live="polite">{text}</div>
}
