import { CONTENT } from '../core/content'
import { findMonitor, specOf } from '../core/geometry'
import { DESK, MAX_ANGLE, MAX_MONITORS, MAX_Z } from '../core/limits'
import { formatLength, heightOffDesk, weightText } from '../core/measure'
import { vesaText } from '../core/catalog'
import { ARM } from '../core/arm'
import { armLimits, heightLimits, partnerOf, rotateBlocked, supportOf, tiltRange } from '../core/placement'
import { TOPS, topName } from '../core/tops'
import type { ArmState, MonitorState } from '../core/types'
import { useAppState, type Store } from '../state/store'
import { Button, Group, Slider } from './controls'
import { Icon } from './icons'
import { WarningCount, WarningList } from './Warnings'

const angleText = (a: number) => (a === 0 ? '0°' : `${Math.abs(a)}° ${a < 0 ? 'left' : 'right'}`)
const tiltText = (t: number) => (t === 0 ? '0°' : `${Math.abs(t)}° ${t < 0 ? 'down' : 'up'}`)

interface Props { store: Store; reveal: (uids: number[]) => void }

export function SidePanel({ store, reveal }: Props) {
  const { layout, selected } = useAppState(store)
  const m = selected === null ? undefined : findMonitor(layout, selected)
  return (
    <aside className="panel side" aria-label={m ? 'Selected monitor' : 'Layout'}>
      {m ? <MonitorPanel store={store} m={m} /> : <LayoutPanel store={store} reveal={reveal} />}
    </aside>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return <div><dt>{label}</dt><dd>{value}</dd></div>
}

function LayoutPanel({ store, reveal }: Props) {
  const { layout, unit, viewOnly } = useAppState(store)
  const { measurements: m } = store.derived()
  const size = (v: number) => formatLength(v, unit)
  const name = (uid: number) => layout.monitors.findIndex((x) => x.uid === uid) + 1
  return (
    <>
      <Group title="Layout">
        {layout.monitors.length ? (
          <ol className="monitors">
            {layout.monitors.map((x) => (
              <li key={x.uid}><button type="button" onClick={() => store.select(x.uid)}>{specOf(store.catalog, x).name}</button></li>
            ))}
          </ol>
        ) : <p className="empty">No monitors yet.</p>}
      </Group>
      <WarningList store={store} onOpen={reveal} />
      {layout.monitors.length > 0 && (
        <Group title="Measurements">
          <dl>
            <Row label="Overall width" value={size(m.width)} />
            <Row label="Overall height" value={size(m.height)} />
            {m.overhangLeft > 0.05 && <Row label="Overhang, left" value={size(m.overhangLeft)} />}
            {m.overhangRight > 0.05 && <Row label="Overhang, right" value={size(m.overhangRight)} />}
            {m.gaps.map((g) => (
              <Row key={`${g.a}-${g.b}`} label={`Gap, ${name(g.a)} to ${name(g.b)}`} value={g.overlapping ? 'Overlapping' : `${size(g.body)} (screens ${size(g.screen)})`} />
            ))}
          </dl>
        </Group>
      )}
      <Group title="Desk">
        {viewOnly ? (
          <dl><Row label="Width" value={size(layout.desk.width)} /><Row label="Depth" value={size(layout.desk.depth)} /><Row label="Top" value={topName(layout.desk.top)} /></dl>
        ) : (
          <>
            <Slider store={store} label="Width" value={layout.desk.width} min={DESK.minWidth} max={DESK.maxWidth} step={DESK.step} format={size} unit={unit} onChange={(width) => store.setDesk({ width })} />
            <Slider store={store} label="Depth" value={layout.desk.depth} min={DESK.minDepth} max={DESK.maxDepth} step={DESK.step} format={size} unit={unit} onChange={(depth) => store.setDesk({ depth })} />
            <div className="tops" role="group" aria-label="Desk top">
              <span>Top</span><span className="top-name" aria-hidden="true">{topName(layout.desk.top)}</span>
              <div className="swatches">
                {TOPS.map((t) => (
                  <button key={t.id} type="button" title={t.name} aria-label={t.name} aria-pressed={t.id === layout.desk.top}
                    style={{ background: t.swatch }} onClick={() => store.setDesk({ top: t.id })} />
                ))}
              </div>
            </div>
          </>
        )}
      </Group>
    </>
  )
}

function MonitorPanel({ store, m }: { store: Store; m: MonitorState }) {
  const { layout, unit, viewOnly } = useAppState(store)
  const spec = specOf(store.catalog, m)
  const size = (v: number) => formatLength(v, unit)
  const height = heightLimits(store.catalog, layout, m)
  const support = supportOf(m)
  const arm = m.arm && { ...m.arm, ...armLimits(store.catalog, layout, m as MonitorState & { arm: ArmState }) }
  const partner = partnerOf(layout, m)
  // A monitor that already shares its arm with a third one has to leave it first.
  const canShare = layout.monitors.filter((o) => o.uid !== m.uid && (o === partner || !partnerOf(layout, o)))
  const label = (o: MonitorState) => `${layout.monitors.indexOf(o) + 1}. ${specOf(store.catalog, o).name}`
  const across = (x: number) => (Math.abs(x) < 0.05 ? 'Desk center' : `${size(Math.abs(x))} ${x < 0 ? 'left' : 'right'}`)
  const tilt = tiltRange(spec, m.mode)
  const noStand = spec.stand ? null : 'This monitor has no stand, so it can only be mounted.'
  const full = layout.monitors.length >= MAX_MONITORS ? `A layout holds up to ${MAX_MONITORS} monitors.` : null
  const gaps = store.derived().measurements.gaps.filter((g) => g.a === m.uid || g.b === m.uid)
  const depthText = (z: number) => (Math.abs(z) < 0.05 ? 'Desk center' : `${size(Math.abs(z))} ${z < 0 ? 'back' : 'forward'}`)
  const only = layout.monitors.every((x) => x.content === m.content)
  return (
    <>
      <div className="head">
      <button type="button" className="back" onClick={() => store.select(null)}><Icon name="back" />All monitors</button>
      <h2>{layout.monitors.indexOf(m) + 1}. {spec.name}</h2>
      <p className="dims">
        {size(spec.outerWidthMm)} × {size(spec.outerHeightMm)}
        {spec.placeholder && <span className="approx">Approximate size</span>}
        {spec.weight && <span className="vesa">Weight: {weightText(spec, unit)}{spec.weight.note && `. ${spec.weight.note}`} <a href={spec.weight.source} target="_blank" rel="noreferrer">Source<span className="sr-only"> for the weight (opens the maker's site)</span></a></span>}
        {spec.vesa && <span className="vesa">VESA mount: {vesaText(spec)}{spec.vesa.note && `. ${spec.vesa.note}`} <a href={spec.vesa.source} target="_blank" rel="noreferrer">Source<span className="sr-only"> for the VESA pattern (opens the maker's site)</span></a></span>}
        {!!spec.estimated?.length && <span className="approx">Estimated: {spec.estimated.join(', ')}</span>}
      </p>
      <WarningCount store={store} />
      </div>

      <Group title="Position">
      {viewOnly ? (
        <dl>
          <Row label="Support" value={{ stand: 'Stand', arm: 'Arm', mount: 'Mount' }[support]} />
          {arm && <><Row label="Arm length" value={size(arm.length)} /><Row label="Clamp" value={across(arm.clampX)} />{partner && <Row label="Shares arm with" value={label(partner)} />}</>}
          <Row label="Front to back" value={depthText(m.z)} />
          <Row label="Angle" value={angleText(m.angle)} />
          <Row label="Tilt" value={tiltText(m.tilt)} />
        </dl>
      ) : (
        <>
          <div className="segmented" role="group" aria-label="Support">
            <Button reason={noStand} aria-pressed={m.mode === 'stand'} onClick={() => store.setMode(m.uid, 'stand')}>Stand</Button>
            <Button aria-pressed={support === 'arm'} onClick={() => store.setMode(m.uid, 'arm')}>Arm</Button>
            <Button aria-pressed={support === 'mount'} onClick={() => store.setMode(m.uid, 'mount')}>Mount</Button>
          </div>
          {noStand && <p className="reason">{noStand}</p>}
          {arm && (
            <>
              <Slider store={store} label="Arm length" value={arm.length} min={arm.shortest} max={ARM.max} step={ARM.step} format={size} unit={unit} onChange={(length) => store.setArm(m.uid, { length })} />
              <Slider store={store} label="Clamp position" value={arm.clampX} min={arm.clamp.min} max={arm.clamp.max} ends={['Left', 'Right']} format={across} unit={unit} onChange={(clampX) => store.setArm(m.uid, { clampX })} />
              {canShare.length > 0 && (
                <label className="share">Share arm with
                  <select className="field" value={partner?.uid ?? ''} onChange={(e) => store.shareArm(m.uid, e.target.value ? Number(e.target.value) : null)}>
                    <option value="">No one</option>
                    {canShare.map((o) => <option key={o.uid} value={o.uid}>{label(o)}</option>)}
                  </select>
                </label>
              )}
            </>
          )}
          <Slider store={store} label="Height of center" value={m.y} min={height.min} max={height.max} format={size} unit={unit}
            onChange={(y, dragged) => store.drag(m.uid, { y }, { x: false, y: true }, dragged)} />
          {height.min >= height.max && <p className="reason">{support === 'arm' ? 'The arm is at its limit here.' : 'This stand has a fixed height.'}</p>}
          <Slider store={store} label="Front to back" value={m.z} min={-MAX_Z} max={MAX_Z} ends={['Back', 'Front']} format={depthText} unit={unit} onChange={(z) => store.move(m.uid, { z })} />
          <Slider store={store} label="Angle" value={m.angle} min={-MAX_ANGLE} max={MAX_ANGLE} ends={['Left', 'Right']} format={angleText} unit="°" onChange={(a) => store.setAngle(m.uid, a)} />
          <Slider store={store} label="Tilt" value={m.tilt} min={tilt.min} max={tilt.max} ends={['Down', 'Up']} format={tiltText} unit="°" onChange={(t) => store.setTilt(m.uid, t)} />
          <div className="actions">
            <Button reason={rotateBlocked(spec, m)} showReason onClick={() => store.rotate(m.uid)}>Rotate clockwise</Button>
          </div>
        </>
      )}
      </Group>
      {!viewOnly && (
        <Group title="Screen">
          <div className="content">
            <select className="field" aria-label="Screen content" value={m.content} onChange={(e) => store.setContent(e.target.value, m.uid)}>
              {CONTENT.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <Button reason={only ? 'Every monitor already shows this.' : null} onClick={() => store.setContent(m.content)}>Apply to all</Button>
          </div>
        </Group>
      )}
      <Group title="Measurements">
      <dl>
        <Row label="Height off the desk" value={size(Math.max(0, heightOffDesk(store.catalog, m)))} />
      </dl>
      {gaps.map((g) => {
        const other = g.a === m.uid ? g.b : g.a
        const o = findMonitor(layout, other)!
        const where = g.kind === 'side' ? (g.a === m.uid ? 'right' : 'left') : g.a === m.uid ? 'above' : 'below'
        return (
          <dl key={other} className="gap">
            <p>{where[0].toUpperCase() + where.slice(1)}: {specOf(store.catalog, o).name} ({layout.monitors.indexOf(o) + 1})</p>
            {g.overlapping ? <Row label="Gap" value="Overlapping" /> : <><Row label="Body gap" value={size(g.body)} /><Row label="Screen gap" value={size(g.screen)} /></>}
          </dl>
        )
      })}

      </Group>
      {!viewOnly && (
        <div className="block actions">
          <Button reason={full} showReason onClick={() => store.duplicate(m.uid)}>Duplicate</Button>
          <Button className="danger" onClick={() => store.remove(m.uid)}>Delete</Button>
        </div>
      )}
    </>
  )
}
