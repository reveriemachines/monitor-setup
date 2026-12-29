import { DEFAULT_CONTENT } from './content'
import { baseCenter, bodyBounds, findMonitor, heightOverlap, isPortrait, positionForEdge, sideEdge, specOf, verticalReach } from './geometry'
import { ceil1, clamp, clampDesk, DEFAULT_DESK, floor1, MAX_ANGLE, MAX_MONITORS, MAX_TOP, MAX_X, MAX_Z, MOUNT_TILT, round1 } from './limits'
import type { Catalog, Desk, Layout, Mode, MonitorSpec, MonitorState, Orientation } from './types'

export interface Change { layout: Layout; message?: string }

export const emptyLayout = (): Layout => ({ desk: DEFAULT_DESK, monitors: [] })

const TOUCH_MM = 1

export const replaceMonitor = (layout: Layout, next: MonitorState): Layout =>
  ({ ...layout, monitors: layout.monitors.map((m) => (m.uid === next.uid ? next : m)) })

const nextUid = (layout: Layout) => Math.max(0, ...layout.monitors.map((m) => m.uid)) + 1

/* ---------- Limits ---------- */

/** Allowed heights for the position, rounded inward to 0.1 mm. max < min means nothing fits. */
export function heightRange(spec: MonitorSpec, mode: Mode, orientation: Orientation, tilt: number) {
  const reach = verticalReach(spec, orientation, tilt)
  let min = reach.below, max = MAX_TOP - reach.above
  if (mode === 'stand' && spec.stand) {
    const half = verticalReach(spec, 0, 0).above
    min = Math.max(min, spec.stand.minTopMm - half)
    max = Math.min(max, spec.stand.maxTopMm - half)
  }
  return { min: ceil1(min), max: floor1(max) }
}

export const tiltRange = (spec: MonitorSpec, mode: Mode) =>
  mode === 'stand' && spec.stand
    ? { min: spec.stand.tiltMinDeg, max: spec.stand.tiltMaxDeg }
    : { min: -MOUNT_TILT, max: MOUNT_TILT }

export function allowedOrientations(spec: MonitorSpec, mode: Mode): Orientation[] {
  if (mode === 'mount') return [0, 90, 180, 270]
  return spec.stand?.canPivot ? [0, 90, 270] : [0]
}

const fits = (spec: MonitorSpec, mode: Mode, o: Orientation, tilt: number) => {
  const r = heightRange(spec, mode, o, tilt)
  return r.min <= r.max
}

/** Moves every value to the nearest allowed one. Leaves valid monitors unchanged. */
export function clampMonitor(spec: MonitorSpec, m: MonitorState): MonitorState {
  const mode: Mode = spec.stand ? m.mode : 'mount'
  const tr = tiltRange(spec, mode)
  let tilt = clamp(Math.round(m.tilt), tr.min, tr.max) + 0
  let orientation = allowedOrientations(spec, mode).includes(m.orientation) ? m.orientation : 0
  // A body too tall for its stand goes back to landscape; a tilt that can't clear the desk is reduced.
  if (!fits(spec, mode, orientation, 0)) orientation = 0
  while (tilt !== 0 && !fits(spec, mode, orientation, tilt)) tilt -= Math.sign(tilt)
  const hr = heightRange(spec, mode, orientation, tilt)
  return {
    ...m, mode, tilt, orientation,
    x: clamp(round1(m.x), -MAX_X, MAX_X),
    y: clamp(round1(m.y), hr.min, hr.max),
    z: clamp(round1(m.z), -MAX_Z, MAX_Z),
    angle: clamp(Math.round(m.angle), -MAX_ANGLE, MAX_ANGLE) + 0,
  }
}

/* ---------- Adding and removing ---------- */

/** Next free place beside the existing monitors (MOVE-2). */
function placeBeside(catalog: Catalog, layout: Layout, spec: MonitorSpec, m: MonitorState): MonitorState {
  if (!layout.monitors.length) return { ...m, x: 0, z: clamp(round1(-layout.desk.depth / 2 + 240), -MAX_Z, MAX_Z) }
  const edges = (side: 'left' | 'right') => layout.monitors.map((o) => sideEdge(specOf(catalog, o), o, side))
  const right = edges('right').reduce((a, b) => (b.x > a.x ? b : a))
  const left = edges('left').reduce((a, b) => (b.x < a.x ? b : a))
  const onRight = positionForEdge(spec, m, 'left', right)
  const onLeft = positionForEdge(spec, m, 'right', left)
  const at = onRight.x <= MAX_X ? onRight : onLeft.x >= -MAX_X ? onLeft : { x: MAX_X, z: onRight.z }
  return { ...m, x: clamp(round1(at.x), -MAX_X, MAX_X), z: clamp(round1(at.z), -MAX_Z, MAX_Z) }
}

export function addMonitor(catalog: Catalog, layout: Layout, catalogId: string): Change & { uid?: number } {
  if (layout.monitors.length >= MAX_MONITORS) return { layout, message: `A layout holds up to ${MAX_MONITORS} monitors.` }
  const spec = specOf(catalog, { catalogId })
  const mode: Mode = spec.stand ? 'stand' : 'mount'
  const range = heightRange(spec, mode, 0, 0)
  const uid = nextUid(layout)
  const m = clampMonitor(spec, {
    uid, catalogId, mode, x: 0, z: 0, y: mode === 'stand' ? (range.min + range.max) / 2 : 400,
    angle: 0, tilt: 0, orientation: 0, content: DEFAULT_CONTENT,
  })
  return { uid, layout: { ...layout, monitors: [...layout.monitors, placeBeside(catalog, layout, spec, m)] } }
}

/** Copies every setting, including height. Only the place on the desk is new. */
export function duplicateMonitor(catalog: Catalog, layout: Layout, uid: number): Change & { uid?: number } {
  const source = findMonitor(layout, uid)
  if (!source) return { layout }
  if (layout.monitors.length >= MAX_MONITORS) return { layout, message: `A layout holds up to ${MAX_MONITORS} monitors.` }
  const copy = placeBeside(catalog, layout, specOf(catalog, source), { ...source, uid: nextUid(layout) })
  return { uid: copy.uid, layout: { ...layout, monitors: [...layout.monitors, copy] } }
}

export const deleteMonitor = (layout: Layout, uid: number): Layout =>
  ({ ...layout, monitors: layout.monitors.filter((m) => m.uid !== uid) })

export const setDesk = (layout: Layout, desk: Partial<Desk>): Layout =>
  ({ ...layout, desk: clampDesk({ ...layout.desk, ...desk }) })

export function setContent(layout: Layout, content: string, uid?: number): Layout {
  return { ...layout, monitors: layout.monitors.map((m) => (uid === undefined || m.uid === uid ? { ...m, content } : m)) }
}

/* ---------- Moving ---------- */

export function moveMonitor(catalog: Catalog, layout: Layout, uid: number, to: { x?: number; y?: number; z?: number }): Layout {
  const m = findMonitor(layout, uid)
  if (!m) return layout
  const next = clampMonitor(specOf(catalog, m), { ...m, ...to })
  return next.x === m.x && next.y === m.y && next.z === m.z ? layout : replaceMonitor(layout, next)
}

/**
 * The neighboring edge this monitor turns around, when exactly one of its side edges touches another monitor's
 * side edge (MOVE-15).
 */
export function sharedEdge(catalog: Catalog, layout: Layout, m: MonitorState) {
  const spec = specOf(catalog, m)
  const touching = (['left', 'right'] as const).flatMap((side) => {
    const mine = sideEdge(spec, m, side)
    for (const o of layout.monitors) {
      if (o.uid === m.uid) continue
      const os = specOf(catalog, o)
      if (heightOverlap(spec, m, os, o) <= 0) continue
      for (const s of ['left', 'right'] as const) {
        const at = sideEdge(os, o, s)
        if (Math.hypot(at.x - mine.x, at.z - mine.z) <= TOUCH_MM + 1e-6) return [{ side, at }]
      }
    }
    return []
  })
  return touching.length === 1 ? touching[0] : null
}

/**
 * Turns a monitor to an angle. Pass the layout from the start of the change, not the previous step, so rounding
 * doesn't build up. If the turn would pass a position limit it stops at the last angle that fits.
 */
export function setAngle(catalog: Catalog, start: Layout, uid: number, angle: number): Layout {
  const m = findMonitor(start, uid)
  if (!m) return start
  const spec = specOf(catalog, m)
  const shared = sharedEdge(catalog, start, m)
  const at = (a: number): MonitorState => {
    const turned = { ...m, angle: a }
    if (a === m.angle) return turned
    if (shared) return { ...turned, ...positionForEdge(spec, turned, shared.side, shared.at) }
    if (m.mode === 'stand') {
      const from = baseCenter(spec, m), to = baseCenter(spec, turned)
      return { ...turned, x: m.x + from.x - to.x, z: m.z + from.z - to.z }
    }
    return turned
  }
  let a = clamp(Math.round(angle), -MAX_ANGLE, MAX_ANGLE) + 0
  let next = at(a)
  while (a !== m.angle && (Math.abs(round1(next.x)) > MAX_X || Math.abs(round1(next.z)) > MAX_Z)) {
    a += Math.sign(m.angle - a)
    next = at(a)
  }
  return replaceMonitor(start, { ...next, angle: a + 0, x: round1(next.x), z: round1(next.z) })
}

export function setTilt(catalog: Catalog, layout: Layout, uid: number, tilt: number): Layout {
  const m = findMonitor(layout, uid)
  return m ? replaceMonitor(layout, clampMonitor(specOf(catalog, m), { ...m, tilt })) : layout
}

/* ---------- Stand, mount and orientation ---------- */

export function setMode(catalog: Catalog, layout: Layout, uid: number, mode: Mode): Change {
  const m = findMonitor(layout, uid)
  if (!m || m.mode === mode) return { layout }
  const spec = specOf(catalog, m)
  if (mode === 'stand' && !spec.stand) return { layout, message: 'This monitor has no stand, so it can only be mounted.' }
  const next = clampMonitor(spec, { ...m, mode })
  const changed = [
    next.y !== m.y && 'height', next.tilt !== m.tilt && 'tilt', next.orientation !== m.orientation && 'orientation',
  ].filter(Boolean) as string[]
  const list = changed.length > 1 ? `${changed.slice(0, -1).join(', ')} and ${changed.at(-1)}` : changed[0]
  return {
    layout: replaceMonitor(layout, next),
    message: changed.length ? `Changed ${list} to fit the ${mode === 'stand' ? "stand's" : "mount's"} range.` : undefined,
  }
}

/** Why the rotate button is unavailable, or null when it works. */
export function rotateBlocked(spec: MonitorSpec, m: MonitorState): string | null {
  if (allowedOrientations(spec, m.mode).length === 1) return "This stand doesn't rotate. Switch to Mount to rotate the monitor."
  return null
}

export function rotateMonitor(catalog: Catalog, layout: Layout, uid: number): Change {
  const m = findMonitor(layout, uid)
  if (!m) return { layout }
  const spec = specOf(catalog, m)
  const blocked = rotateBlocked(spec, m)
  if (blocked) return { layout, message: blocked }
  const allowed = allowedOrientations(spec, m.mode)
  const orientation = allowed[(allowed.indexOf(m.orientation) + 1) % allowed.length]
  const range = heightRange(spec, m.mode, orientation, m.tilt)
  if (range.min > range.max)
    return { layout, message: `Can't rotate: the stand doesn't go high enough to keep the ${isPortrait(orientation) ? 'portrait ' : ''}screen off the desk.` }
  const y = clamp(m.y, range.min, range.max)
  return {
    layout: replaceMonitor(layout, { ...m, orientation, y }),
    message: y > m.y ? 'Raised the monitor so it clears the desk.' : y < m.y ? 'Lowered the monitor to stay within the height limit.' : undefined,
  }
}

/** Bounds of all bodies, or null for an empty layout. */
export function layoutBounds(catalog: Catalog, layout: Layout) {
  if (!layout.monitors.length) return null
  return layout.monitors.map((m) => bodyBounds(specOf(catalog, m), m)).reduce((a, b) => ({
    minX: Math.min(a.minX, b.minX), maxX: Math.max(a.maxX, b.maxX),
    minY: Math.min(a.minY, b.minY), maxY: Math.max(a.maxY, b.maxY),
    minZ: Math.min(a.minZ, b.minZ), maxZ: Math.max(a.maxZ, b.maxZ),
  }))
}
