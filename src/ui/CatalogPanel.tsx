import { useEffect, useMemo, useRef, useState } from 'react'
import { brands, searchCatalog, type Range } from '../core/catalog'
import { MAX_MONITORS } from '../core/limits'
import { formatLength, type Unit } from '../core/measure'
import type { MonitorSpec } from '../core/types'
import { readyThumbnail, requestThumbnail } from '../scene/thumbnails'
import { useAppState, type Store } from '../state/store'
import { Button } from './controls'
import { Icon } from './icons'

/** A picture drawn from the monitor's own 3D model, made when it first scrolls into view. */
function Thumb({ spec }: { spec: MonitorSpec }) {
  const [url, setUrl] = useState(() => readyThumbnail(spec))
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (url) return
    let cancel = () => {}
    const seen = new IntersectionObserver(([e]) => {
      cancel()
      cancel = e.isIntersecting ? requestThumbnail(spec, setUrl) : () => {}
    }, { rootMargin: '200px' })
    seen.observe(ref.current!)
    return () => { seen.disconnect(); cancel() }
  }, [spec, url])
  return <div ref={ref}>{url ? <img className="thumb" src={url} alt="" /> : <Outline spec={spec} />}</div>
}

/** A plain front view, shown until the picture is ready or when 3D graphics are unavailable. */
function Outline({ spec }: { spec: MonitorSpec }) {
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

type Typed = readonly [string, string]
const BLANK: Typed = ['', '']
const MM = { in: 25.4, cm: 10 }
/** Reads what was typed, in millimeters or inches depending on `scale`. Blank or half-typed numbers set no limit. */
const toRange = (typed: Typed, scale = 1): Range => {
  const read = (t: string) => { const v = parseFloat(t.replace(',', '.')); return Number.isFinite(v) ? v * scale : null }
  return [read(typed[0]), read(typed[1])]
}
const convert = (typed: Typed, from: Unit, to: Unit) =>
  toRange(typed, MM[from] / MM[to]).map((v) => (v === null ? '' : String(Number(v.toFixed(1))))) as unknown as Typed

function RangeField({ label, unit, typed, limits, onChange }: { label: string; unit: string; typed: Typed; limits: Typed; onChange: (t: Typed) => void }) {
  const field = (i: 0 | 1) => (
    <input inputMode="decimal" autoComplete="off" aria-label={`${label} ${i ? 'to' : 'from'}, ${unit}`} placeholder={limits[i]} value={typed[i]}
      onChange={(e) => onChange(i ? [typed[0], e.target.value] : [e.target.value, typed[1]])} />
  )
  return <div className="range" role="group" aria-label={label}><span>{label}</span>{field(0)}<span>to</span>{field(1)}<span>{unit}</span></div>
}

export function CatalogPanel({ store }: { store: Store }) {
  const { layout, unit } = useAppState(store)
  const [query, setQuery] = useState('')
  const [brand, setBrand] = useState('')
  const [diagonal, setDiagonal] = useState(BLANK)
  const [size, setSize] = useState({ unit, width: BLANK, height: BLANK })
  // Typed sizes follow the unit switch, so the filter keeps its meaning.
  if (size.unit !== unit) setSize({ unit, width: convert(size.width, size.unit, unit), height: convert(size.height, size.unit, unit) })

  const { names, limits } = useMemo(() => {
    const all = [...store.catalog.values()]
    const ends = (f: (s: MonitorSpec) => number, scale: number): Typed => {
      const v = all.map((s) => f(s) / scale)
      return v.length ? [Math.min(...v).toFixed(1), Math.max(...v).toFixed(1)] : BLANK
    }
    return { names: brands(store.catalog), limits: { diagonal: ends((s) => s.diagonalIn, 1), width: ends((s) => s.activeWidthMm, MM[unit]), height: ends((s) => s.activeHeightMm, MM[unit]) } }
  }, [store, unit])
  const found = useMemo(() => searchCatalog(store.catalog, query, {
    brand, diagonalIn: toRange(diagonal), widthMm: toRange(size.width, MM[size.unit]), heightMm: toRange(size.height, MM[size.unit]),
  }), [store, query, brand, diagonal, size])
  const filtered = !!(query || brand || [diagonal, size.width, size.height].some((t) => t[0] || t[1]))
  const clear = () => { setQuery(''); setBrand(''); setDiagonal(BLANK); setSize({ unit, width: BLANK, height: BLANK }) }
  const full = layout.monitors.length >= MAX_MONITORS ? `A layout holds up to ${MAX_MONITORS} monitors. Delete one to add another.` : null
  return (
    <aside className="panel catalog" aria-label="Monitor catalog">
      <div className="head">
        <h2>Monitors</h2>
        <div className="count">
          <span role="status">{found.length === store.catalog.size ? `${found.length} monitors` : `${found.length} of ${store.catalog.size} monitors`}</span>
          {filtered && <button type="button" className="text-button" onClick={clear}>Clear filters</button>}
        </div>
      </div>
      <details className="block" open>
        <summary>Filters<Icon name="chevron" /></summary>
        <div className="filters" role="group" aria-label="Filters">
          <label className="brand"><span>Brand</span>
            <select className="field" value={brand} onChange={(e) => setBrand(e.target.value)}>
              <option value="">All brands</option>
              {names.map((n) => <option key={n}>{n}</option>)}
            </select>
          </label>
          <RangeField label="Diagonal" unit="in" typed={diagonal} limits={limits.diagonal} onChange={setDiagonal} />
          <RangeField label="Screen width" unit={unit} typed={size.width} limits={limits.width} onChange={(width) => setSize({ ...size, width })} />
          <RangeField label="Screen height" unit={unit} typed={size.height} limits={limits.height} onChange={(height) => setSize({ ...size, height })} />
        </div>
      </details>
      {full && <p className="notice" role="status">{full}</p>}
      <div className="results">
        <ul>
          {found.map((s) => (
            <li key={s.id}>
              <div className="picture">
                <Thumb spec={s} />
                <Button className="add" reason={full} aria-label={`Add ${s.name}`} onClick={() => store.add(s.id)}><Icon name="plus" /></Button>
              </div>
              <div className="info">
                <strong>{s.name}</strong>
                <span>{s.resolution[0]} × {s.resolution[1]}</span>
                <span>{s.curveRadiusMm ? `Curved ${s.curveRadiusMm}R` : 'Flat'}</span>
                <span><span className="sr-only">Screen </span>{formatLength(s.activeWidthMm, unit).split(' ')[0]} × {formatLength(s.activeHeightMm, unit)}</span>
                {s.placeholder && <span className="approx">Approximate size</span>}
                {!!s.estimated?.length && <span className="approx">Partly estimated</span>}
              </div>
            </li>
          ))}
        </ul>
        {!found.length && <p className="empty">No monitors match. Try a wider range or clear the filters.</p>}
      </div>
      <div className="search-bar">
        <Icon name="search" />
        <input type="search" className="search" placeholder="Name, brand or resolution" aria-label="Search monitors" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
    </aside>
  )
}
