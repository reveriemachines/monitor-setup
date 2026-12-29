import { calculatedSize } from './catalog'
import { backShape, basePieces, basePlan, bodySolids } from './shape'
import type { Catalog, Layout, MonitorSpec, MonitorState, Orientation, Side, Vec3 } from './types'

const RAD = Math.PI / 180
const SIDES: Side[] = ['top', 'right', 'bottom', 'left']

export type Pose = Pick<MonitorState, 'x' | 'y' | 'z' | 'angle' | 'tilt' | 'orientation'>

export const specOf = (catalog: Catalog, m: { catalogId: string }): MonitorSpec => {
  const s = catalog.get(m.catalogId)
  if (!s) throw new Error(`Unknown monitor ${m.catalogId}`)
  return s
}
export const findMonitor = (layout: Layout, uid: number) => layout.monitors.find((m) => m.uid === uid)

export const isPortrait = (o: Orientation) => o === 90 || o === 270

/** Rotates a direction by orientation, then tilt, then angle. */
export function rotate(p: Vec3, pose: Pick<Pose, 'angle' | 'tilt' | 'orientation'>): Vec3 {
  const o = pose.orientation * RAD, t = pose.tilt * RAD, a = pose.angle * RAD
  // Clockwise as the viewer sees it.
  const x1 = p.x * Math.cos(o) + p.y * Math.sin(o)
  const y1 = -p.x * Math.sin(o) + p.y * Math.cos(o)
  // Positive tilt faces upward: the top moves back.
  const y2 = y1 * Math.cos(t) + p.z * Math.sin(t)
  const z2 = -y1 * Math.sin(t) + p.z * Math.cos(t)
  // Positive angle faces the viewer's right.
  return { x: x1 * Math.cos(a) + z2 * Math.sin(a), y: y2, z: -x1 * Math.sin(a) + z2 * Math.cos(a) }
}

export function toWorld(p: Vec3, pose: Pose): Vec3 {
  const r = rotate(p, pose)
  return { x: pose.x + r.x, y: pose.y + r.y, z: pose.z + r.z }
}

/** Points along the front curve (or flat face) in the unrotated body frame. */
export function frontProfile(spec: MonitorSpec, segments: number): { x: number; z: number }[] {
  const { arc } = calculatedSize(spec)
  const r = spec.curveRadiusMm
  if (r === null) return [{ x: -arc / 2, z: 0 }, { x: arc / 2, z: 0 }]
  return Array.from({ length: segments + 1 }, (_, i) => {
    const t = (-arc / 2 + (arc * i) / segments) / r
    return { x: r * Math.sin(t), z: r * (1 - Math.cos(t)) }
  })
}

const outlineCache = new WeakMap<MonitorSpec, Vec3[]>()
/** Body corner points, sampled finely enough on curves that extents are exact to about 0.02 mm. */
function bodyPoints(spec: MonitorSpec): Vec3[] {
  let pts = outlineCache.get(spec)
  if (!pts) {
    const h = calculatedSize(spec).height / 2, { edge } = backShape(spec)
    pts = [
      ...frontProfile(spec, 96).flatMap(({ x, z }) => [-h, h].flatMap((y) => [{ x, y, z }, { x, y, z: z - edge }])),
      ...bodySolids(spec).flatMap((s) => s.points.filter((p) => Math.abs(p.y) < h - 0.01)),
    ]
    outlineCache.set(spec, pts)
  }
  return pts
}

export interface Bounds { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number }

export function bodyBounds(spec: MonitorSpec, pose: Pose): Bounds {
  const b: Bounds = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, minZ: Infinity, maxZ: -Infinity }
  for (const p of bodyPoints(spec)) {
    const w = toWorld(p, pose)
    b.minX = Math.min(b.minX, w.x); b.maxX = Math.max(b.maxX, w.x)
    b.minY = Math.min(b.minY, w.y); b.maxY = Math.max(b.maxY, w.y)
    b.minZ = Math.min(b.minZ, w.z); b.maxZ = Math.max(b.maxZ, w.z)
  }
  return b
}

/** How far the body reaches below and above its position. */
export function verticalReach(spec: MonitorSpec, orientation: Orientation, tilt: number) {
  const b = bodyBounds(spec, { x: 0, y: 0, z: 0, angle: 0, tilt, orientation })
  return { below: -b.minY, above: b.maxY }
}

/** Half width and height as the viewer sees them, plus how far the front edges sit forward. */
export function viewedSize(spec: MonitorSpec, orientation: Orientation) {
  const { width, height, sagitta } = calculatedSize(spec)
  return isPortrait(orientation)
    ? { halfW: height / 2, halfH: width / 2, sideZ: sagitta, topZ: sagitta }
    : { halfW: width / 2, halfH: height / 2, sideZ: sagitta, topZ: 0 }
}

/** The bezel on the side the viewer sees, after orientation. */
export function viewedBezel(spec: MonitorSpec, orientation: Orientation, side: Side): number {
  return spec.bezelMm[SIDES[(SIDES.indexOf(side) - orientation / 90 + 4) % 4]]
}

/** A front side edge in plan view, as if tilt were 0. */
export function sideEdge(spec: MonitorSpec, pose: Pose, side: 'left' | 'right'): { x: number; z: number } {
  const v = viewedSize(spec, pose.orientation)
  const a = pose.angle * RAD
  const lx = side === 'left' ? -v.halfW : v.halfW
  return { x: pose.x + lx * Math.cos(a) + v.sideZ * Math.sin(a), z: pose.z - lx * Math.sin(a) + v.sideZ * Math.cos(a) }
}

/** Position offset that puts the given side edge at a point. */
export function positionForEdge(spec: MonitorSpec, pose: Pose, side: 'left' | 'right', at: { x: number; z: number }) {
  const e = sideEdge(spec, pose, side)
  return { x: pose.x + at.x - e.x, z: pose.z + at.z - e.z }
}

export function heightOverlap(a: MonitorSpec, pa: Pose, b: MonitorSpec, pb: Pose): number {
  const ha = viewedSize(a, pa.orientation).halfH, hb = viewedSize(b, pb.orientation).halfH
  return Math.min(pa.y + ha, pb.y + hb) - Math.max(pa.y - ha, pb.y - hb)
}

/** Center of the stand base in plan view. */
export function baseCenter(spec: MonitorSpec, pose: Pose) {
  const off = spec.stand?.baseOffsetMm ?? 0
  return { x: pose.x - off * Math.sin(pose.angle * RAD), z: pose.z - off * Math.cos(pose.angle * RAD) }
}

const onDesk = (spec: MonitorSpec, pose: Pose) => {
  const c = baseCenter(spec, pose), a = pose.angle * RAD
  return ({ x, z }: { x: number; z: number }) => ({
    x: c.x + x * Math.cos(a) + z * Math.sin(a), z: c.z - x * Math.sin(a) + z * Math.cos(a),
  })
}

export const baseCorners = (spec: MonitorSpec, pose: Pose) => basePlan(spec).map(onDesk(spec, pose))

/** Convex pieces of the base, on the desk. */
export const baseParts = (spec: MonitorSpec, pose: Pose) => basePieces(spec).map((p) => p.map(onDesk(spec, pose)))
