import { ARM, armHeights, armReaches, clampLimit, clampRange, fitArm, shortestArm, type Keep } from './arm'
import { DEFAULT_CONTENT } from './content'
import { baseCenter, bodyBounds, findMonitor, heightOverlap, isPortrait, positionForEdge, sideEdge, specOf, verticalReach } from './geometry'
import { ceil1, clamp, clampDesk, DEFAULT_DESK, floor1, MAX_ANGLE, MAX_MONITORS, MAX_TOP, MAX_X, MAX_Z, MOUNT_TILT, round1 } from './limits'
import type { ArmState, Catalog, Desk, Layout, Mode, MonitorSpec, MonitorState, Orientation, Support } from './types'

export interface Change { layout: Layout; message?: string }

export const emptyLayout = (): Layout => ({ desk: DEFAULT_DESK, monitors: [] })

const TOUCH_MM = 1

function sameMonitor(a: MonitorState, b: MonitorState) {
  return a === b || (a.uid === b.uid && a.catalogId === b.catalogId && a.mode === b.mode &&
    a.x === b.x && a.y === b.y && a.z === b.z && a.angle === b.angle && a.tilt === b.tilt &&
    a.orientation === b.orientation && a.content === b.content && a.arm?.length === b.arm?.length &&
    a.arm?.clampX === b.arm?.clampX && a.arm?.with === b.arm?.with)
}

export function sameLayout(a: Layout, b: Layout) {
  return a === b || (a.desk.width === b.desk.width && a.desk.depth === b.desk.depth &&
    a.desk.top === b.desk.top && a.monitors.length === b.monitors.length &&
    a.monitors.every((m, i) => sameMonitor(m, b.monitors[i])))
}

export function replaceMonitor(layout: Layout, next: MonitorState): Layout {
  const current = findMonitor(layout, next.uid)
  if (!current || sameMonitor(current, next)) return layout
  return { ...layout, monitors: layout.monitors.map((m) => m === current ? next : m) }
}

export const supportOf = (m: MonitorState): Support => (m.arm ? 'arm' : m.mode)

/** Puts a changed monitor into the layout, within reach of its arm if it has one. */
const settle = (catalog: Catalog, layout: Layout, next: MonitorState, keep?: Keep): Layout =>
  replaceMonitor(layout, fitArm(specOf(catalog, next), next, layout.desk, keep))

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

/** Allowed heights for one monitor in its layout, including what its arm can hold. */
export function heightLimits(catalog: Catalog, layout: Layout, m: MonitorState) {
  const spec = specOf(catalog, m), r = heightRange(spec, m.mode, m.orientation, m.tilt)
  if (!m.arm) return r
  const a = armHeights(spec, m, m.arm, layout.desk)
  return { min: Math.min(m.y, Math.max(r.min, a.min)), max: Math.max(m.y, Math.min(r.max, a.max)) }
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
  const { arm, ...rest } = m
  return {
    ...rest, ...(arm && mode === 'mount' ? { arm } : {}), mode, tilt, orientation,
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
  const spec = specOf(catalog, source)
  const beside = placeBeside(catalog, layout, spec, { ...source, uid: nextUid(layout) })
  const copy = beside.arm ? attach(spec, beside, layout.desk, beside.arm.clampX + beside.x - source.x, beside.arm.length) : beside
  return { uid: copy.uid, layout: { ...layout, monitors: [...layout.monitors, copy] } }
}

export const deleteMonitor = (layout: Layout, uid: number): Layout =>
  ({ ...layout, monitors: leaveShared(layout, uid).monitors.filter((m) => m.uid !== uid) })

export function setDesk(catalog: Catalog, layout: Layout, change: Partial<Desk>): Layout {
  const desk = clampDesk({ ...layout.desk, ...change })
  if (desk.width === layout.desk.width && desk.depth === layout.desk.depth && desk.top === layout.desk.top) return layout
  return { ...layout, desk, monitors: layout.monitors.map((m) => (m.arm ? fitArm(specOf(catalog, m), m, desk) : m)) }
}

export function setContent(layout: Layout, content: string, uid?: number): Layout {
  const changes = (m: MonitorState) => (uid === undefined || m.uid === uid) && m.content !== content
  if (!layout.monitors.some(changes)) return layout
  return { ...layout, monitors: layout.monitors.map((m) => changes(m) ? { ...m, content } : m) }
}

/* ---------- Moving ---------- */

export function moveMonitor(catalog: Catalog, layout: Layout, uid: number, to: { x?: number; y?: number; z?: number }): Layout {
  const m = findMonitor(layout, uid)
  if (!m) return layout
  const spec = specOf(catalog, m)
  const keep = to.x === undefined && to.z !== undefined ? 'z' : 'x'
  const next = fitArm(spec, clampMonitor(spec, { ...m, ...to }), layout.desk, keep)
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
  return settle(catalog, start, { ...next, angle: a + 0, x: round1(next.x), z: round1(next.z) })
}

export function setTilt(catalog: Catalog, layout: Layout, uid: number, tilt: number): Layout {
  const m = findMonitor(layout, uid)
  return m ? settle(catalog, layout, clampMonitor(specOf(catalog, m), { ...m, tilt })) : layout
}

/* ---------- Stand, mount and orientation ---------- */

/** Gives a monitor an arm, long enough to hold it where it is if any arm can. */
function attach(spec: MonitorSpec, m: MonitorState, desk: Desk, x = m.x, atLeast: number = ARM.start): MonitorState {
  const limit = clampLimit(desk), clampX = clamp(Math.round(x), -limit, limit) + 0
  const held = armReaches(spec, m, { length: atLeast, clampX }, desk)
  return fitArm(spec, { ...m, arm: { length: held ? atLeast : clamp(shortestArm(spec, m, clampX, desk), atLeast, ARM.max), clampX } }, desk)
}

const withoutPartner = (m: MonitorState): MonitorState => {
  if (m.arm?.with === undefined) return m
  const { with: _, ...arm } = m.arm
  return { ...m, arm }
}
/** The monitor that shares this one's clamp and post, if any. */
export const partnerOf = (layout: Layout, m: MonitorState) => (m.arm?.with === undefined ? undefined : findMonitor(layout, m.arm.with))

/** Makes a shared arm single again. Both monitors keep their place, and the clamp stays where it is. */
function leaveShared(layout: Layout, uid: number): Layout {
  const m = findMonitor(layout, uid), other = m && partnerOf(layout, m)
  return m && other ? replaceMonitor(replaceMonitor(layout, withoutPartner(m)), withoutPartner(other)) : layout
}

/**
 * Puts two monitors on one clamp and post, halfway between them. Each keeps its own height and arm length. With
 * null, the other monitor gets its own clamp again.
 */
export function shareArm(catalog: Catalog, layout: Layout, uid: number, otherUid: number | null): Change {
  const m = findMonitor(layout, uid)
  if (!m?.arm || uid === otherUid || (m.arm.with ?? null) === otherUid) return { layout }
  const old = partnerOf(layout, m)
  let next = leaveShared(layout, uid)
  if (old?.arm) next = replaceMonitor(next, attach(specOf(catalog, old), old, layout.desk, old.x, old.arm.length))
  const other = otherUid === null ? undefined : findMonitor(next, otherUid)
  if (other) {
    next = leaveShared(next, other.uid)
    const { arm: _, ...free } = other
    const x = (m.x + other.x) / 2
    const join = (from: MonitorState, length: number, partner: number) => {
      const held = attach(specOf(catalog, from), from, layout.desk, x, length)
      next = replaceMonitor(next, { ...held, arm: { ...held.arm!, with: partner } })
    }
    join(m, m.arm.length, other.uid)
    join(clampMonitor(specOf(catalog, other), { ...free, mode: 'mount' }), other.arm?.length ?? m.arm.length, uid)
  }
  const moved = layout.monitors.some((a) => {
    const b = findMonitor(next, a.uid)!
    return a.x !== b.x || a.y !== b.y || a.z !== b.z
  })
  return { layout: next, message: moved ? `Changed position to fit the ${other ? 'shared arm' : 'arm'}'s range.` : undefined }
}

/** Shortest length and clamp positions that leave the monitor, and any partner, where they are. */
export function armLimits(catalog: Catalog, layout: Layout, m: MonitorState & { arm: ArmState }) {
  const spec = specOf(catalog, m), other = partnerOf(layout, m)
  const mine = clampRange(spec, m, m.arm, layout.desk)
  const theirs = other?.arm ? clampRange(specOf(catalog, other), other, other.arm, layout.desk) : mine
  return {
    shortest: Math.min(m.arm.length, shortestArm(spec, m, m.arm.clampX, layout.desk)),
    clamp: { min: Math.max(mine.min, theirs.min), max: Math.min(mine.max, theirs.max) },
  }
}

export function setArm(catalog: Catalog, layout: Layout, uid: number, change: { length?: number; clampX?: number }): Layout {
  const m = findMonitor(layout, uid)
  if (!m?.arm) return layout
  const limits = armLimits(catalog, layout, m as MonitorState & { arm: ArmState })
  const other = partnerOf(layout, m)
  const length = clamp(Math.round(change.length ?? m.arm.length), limits.shortest, ARM.max)
  const { min, max } = limits.clamp
  const requested = clamp(Math.round(change.clampX ?? m.arm.clampX), min, max) + 0
  // Minimum reach can leave a gap on either arm. Find the closest valid whole
  // millimeter, preferring the current side of the post on a tie.
  const valid = (x: number) => x >= min && x <= max &&
    armReaches(specOf(catalog, m), m, { length, clampX: x }, layout.desk) &&
    (!other?.arm || armReaches(specOf(catalog, other), other, { ...other.arm, clampX: x }, layout.desk))
  const direction = Math.sign(m.arm.clampX - requested)
  let clampX = m.arm.clampX
  for (let d = 0; d < Math.abs(m.arm.clampX - requested); d++) {
    if (valid(requested + direction * d)) { clampX = requested + direction * d; break }
    if (valid(requested - direction * d)) { clampX = requested - direction * d; break }
  }
  if (length === m.arm.length && clampX === m.arm.clampX) return layout
  const next = replaceMonitor(layout, { ...m, arm: { ...m.arm, length, clampX } })
  return other?.arm ? replaceMonitor(next, { ...other, arm: { ...other.arm, clampX } }) : next
}

export function setMode(catalog: Catalog, layout: Layout, uid: number, support: Support): Change {
  const m = findMonitor(layout, uid)
  if (!m || supportOf(m) === support) return { layout }
  const mode: Mode = support === 'stand' ? 'stand' : 'mount'
  const spec = specOf(catalog, m)
  if (mode === 'stand' && !spec.stand) return { layout, message: 'This monitor has no stand, so it can only be mounted.' }
  const { arm: _, ...free } = m
  let next = clampMonitor(spec, { ...free, mode })
  if (support === 'arm') next = attach(spec, next, layout.desk)
  const changed = [
    (next.x !== m.x || next.z !== m.z) && 'position', next.y !== m.y && 'height', next.tilt !== m.tilt && 'tilt', next.orientation !== m.orientation && 'orientation',
  ].filter(Boolean) as string[]
  const list = changed.length > 1 ? `${changed.slice(0, -1).join(', ')} and ${changed.at(-1)}` : changed[0]
  return {
    layout: replaceMonitor(leaveShared(layout, uid), next),
    message: changed.length ? `Changed ${list} to fit the ${support}'s range.` : undefined,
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
    layout: settle(catalog, layout, { ...m, orientation, y }),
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
