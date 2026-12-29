import { findMonitor, specOf } from '../core/geometry'
import { DESK, MAX_ANGLE, MAX_MONITORS, MAX_Z } from '../core/limits'
import { formatLength } from '../core/measure'
import { heightRange, rotateBlocked, tiltRange } from '../core/placement'
import type { MonitorState } from '../core/types'
import { useAppState, type Store } from '../state/store'
import { Button, Slider } from './controls'

const angleText = (a: number) => (a === 0 ? '0°' : `${Math.abs(a)}° ${a < 0 ? 'left' : 'right'}`)
const tiltText = (t: number) => (t === 0 ? '0°' : `${Math.abs(t)}° ${t < 0 ? 'down' : 'up'}`)

export function SidePanel({ store }: { store: Store }) {
  const { layout, selected } = useAppState(store)
  const m = selected === null ? undefined : findMonitor(layout, selected)
  return (
    <aside className="panel side" aria-label={m ? 'Selected monitor' : 'Layout'}>
      {m ? <MonitorPanel store={store} m={m} /> : <LayoutPanel store={store} />}
    </aside>
  )
}

function LayoutPanel({ store }: { store: Store }) {
  const { layout, unit } = useAppState(store)
  const size = (v: number) => formatLength(v, unit)
  return (
    <>
      <h2>Layout</h2>
      {layout.monitors.length ? (
        <ol className="monitors">
          {layout.monitors.map((m) => (
            <li key={m.uid}>
              <button type="button" onClick={() => store.select(m.uid)}>{specOf(store.catalog, m).name}</button>
            </li>
          ))}
        </ol>
      ) : <p className="empty">No monitors yet.</p>}
      <h2>Desk</h2>
      <Slider store={store} label="Width" value={layout.desk.width} min={DESK.minWidth} max={DESK.maxWidth} step={DESK.step} format={size} onChange={(width) => store.setDesk({ width })} />
      <Slider store={store} label="Depth" value={layout.desk.depth} min={DESK.minDepth} max={DESK.maxDepth} step={DESK.step} format={size} onChange={(depth) => store.setDesk({ depth })} />
    </>
  )
}

function MonitorPanel({ store, m }: { store: Store; m: MonitorState }) {
  const { layout, unit } = useAppState(store)
  const spec = specOf(store.catalog, m)
  const size = (v: number) => formatLength(v, unit)
  const height = heightRange(spec, m.mode, m.orientation, m.tilt)
  const tilt = tiltRange(spec, m.mode)
  const noStand = spec.stand ? null : 'This monitor has no stand, so it can only be mounted.'
  return (
    <>
      <button type="button" className="back" onClick={() => store.select(null)}>‹ All monitors</button>
      <h2>{layout.monitors.indexOf(m) + 1}. {spec.name}</h2>
      <p className="dims">
        {size(spec.outerWidthMm)} × {size(spec.outerHeightMm)}
        {spec.placeholder && <span className="approx">Approximate size</span>}
      </p>

      <div className="segmented" role="group" aria-label="Support">
        <Button reason={noStand} aria-pressed={m.mode === 'stand'} onClick={() => store.setMode(m.uid, 'stand')}>Stand</Button>
        <Button aria-pressed={m.mode === 'mount'} onClick={() => store.setMode(m.uid, 'mount')}>Mount</Button>
      </div>
      {noStand && <p className="reason">{noStand}</p>}

      <Slider store={store} label="Height of center" value={m.y} min={height.min} max={height.max} format={size} onChange={(y) => store.move(m.uid, { y })} />
      {height.min >= height.max && <p className="reason">This stand has a fixed height.</p>}
      <Slider store={store} label="Front to back" value={m.z} min={-MAX_Z} max={MAX_Z} ends={['Back', 'Front']}
        format={(z) => (Math.abs(z) < 0.05 ? 'Desk center' : `${size(Math.abs(z))} ${z < 0 ? 'back' : 'forward'}`)} onChange={(z) => store.move(m.uid, { z })} />
      <Slider store={store} label="Angle" value={m.angle} min={-MAX_ANGLE} max={MAX_ANGLE} ends={['Left', 'Right']} format={angleText} onChange={(a) => store.setAngle(m.uid, a)} />
      <Slider store={store} label="Tilt" value={m.tilt} min={tilt.min} max={tilt.max} ends={['Down', 'Up']} format={tiltText} onChange={(t) => store.setTilt(m.uid, t)} />

      <div className="actions">
        <Button reason={rotateBlocked(spec, m)} showReason onClick={() => store.rotate(m.uid)}>Rotate clockwise</Button>
        <Button reason={layout.monitors.length >= MAX_MONITORS ? `A layout holds up to ${MAX_MONITORS} monitors.` : null} showReason onClick={() => store.duplicate(m.uid)}>Duplicate</Button>
        <Button className="danger" onClick={() => store.remove(m.uid)}>Delete</Button>
      </div>
    </>
  )
}
