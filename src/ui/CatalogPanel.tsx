import { useMemo, useState } from 'react'
import { searchCatalog } from '../core/catalog'
import { MAX_MONITORS } from '../core/limits'
import type { MonitorSpec } from '../core/types'
import { useAppState, type Store } from '../state/store'
import { Button } from './controls'

/** A front view at one shared scale, so sizes can be compared in the list. */
function Thumb({ spec }: { spec: MonitorSpec }) {
  const { top, left } = spec.bezelMm
  return (
    <svg className="thumb" viewBox="0 0 1200 560" aria-hidden="true">
      <g transform={`translate(${(1200 - spec.outerWidthMm) / 2} ${(560 - spec.outerHeightMm) / 2})`}>
        <rect width={spec.outerWidthMm} height={spec.outerHeightMm} rx="12" fill={spec.bodyColor} stroke="#6b7078" strokeWidth="6" />
        <rect x={left} y={top} width={spec.outerWidthMm - left - spec.bezelMm.right} height={spec.outerHeightMm - top - spec.bezelMm.bottom} fill="#4f83ad" />
      </g>
    </svg>
  )
}

export function CatalogPanel({ store, focusScene }: { store: Store; focusScene: () => void }) {
  const { layout } = useAppState(store)
  const [query, setQuery] = useState('')
  const found = useMemo(() => searchCatalog(store.catalog, query), [store, query])
  const full = layout.monitors.length >= MAX_MONITORS ? `A layout holds up to ${MAX_MONITORS} monitors. Delete one to add another.` : null
  return (
    <aside className="panel catalog" aria-label="Monitor catalog">
      <h2>Monitors</h2>
      <input type="search" className="search" placeholder="Search name, size or resolution" aria-label="Search monitors" value={query} onChange={(e) => setQuery(e.target.value)} />
      {full && <p className="notice" role="status">{full}</p>}
      <ul>
        {found.map((s) => (
          <li key={s.id}>
            <Thumb spec={s} />
            <div className="info">
              <strong>{s.name}</strong>
              <span>{s.resolution[0]} × {s.resolution[1]} · {s.curveRadiusMm ? `Curved ${s.curveRadiusMm}R` : 'Flat'}</span>
              {s.placeholder && <span className="approx">Approximate size</span>}
            </div>
            <Button className="small" reason={full} aria-label={`Add ${s.name}`} onClick={(e) => {
              store.add(s.id)
              // After a mouse click, movement keys should work right away. Keyboard users stay in the list.
              if (e.detail > 0) focusScene()
            }}>Add</Button>
          </li>
        ))}
      </ul>
      {!found.length && <p className="empty">No monitors match “{query}”.</p>}
    </aside>
  )
}
