import { calculatedSize } from './catalog'
import type { MonitorSpec, MonitorState, Vec3 } from './types'

/** Thickness of every stand base. */
export const STAND_BASE_HEIGHT = 8
/** Curve segments used for overlap. 24 keeps the 49-inch 1000R curve within 0.32 mm. */
export const CURVE_SEGMENTS = 24
const FLAT_SEGMENTS = 8

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
/** Rises quickly, then levels off, like the back of a real housing. */
const ease = (t: number) => 1 - (1 - clamp(t, 0, 1)) ** 2

/** The back of the body: a thin edge that swells to full depth, plus an optional round hub for the stand. */
export function backShape(spec: MonitorSpec) {
  const { arc, height } = calculatedSize(spec)
  const b = spec.back
  const edge = b ? b.edgeMm : Math.min(spec.bodyDepthMm, clamp(spec.bodyDepthMm * 0.3, 8, 18))
  const depth = b?.hub ? b.hub.fromMm : spec.bodyDepthMm
  return {
    edge, depth,
    side: Math.min(arc / 2, b?.sideRiseMm ?? arc * 0.4),
    top: b?.topRiseMm ?? height * 0.35,
    bottom: b?.bottomRiseMm ?? height * 0.08,
    hub: b?.hub ?? null,
    /** The same thickness all over, like the Apple displays. */
    slab: depth - edge < 0.5,
  }
}

/** Body thickness at a point: s along the curve from the center, y up from the center. Leaves out the hub. */
export function backDepth(spec: MonitorSpec, s: number, y: number): number {
  const k = backShape(spec), { arc, height } = calculatedSize(spec)
  if (k.slab) return k.edge
  const across = ease((arc / 2 - Math.abs(s)) / k.side)
  const up = Math.min(ease((height / 2 - y) / k.top), ease((y + height / 2) / k.bottom))
  return k.edge + (k.depth - k.edge) * across * up
}

/** Heights where the back changes slope, from bottom to top. */
export function backLevels(spec: MonitorSpec, topSteps: number, bottomSteps: number): number[] {
  const k = backShape(spec), h = calculatedSize(spec).height / 2
  if (k.slab) return [-h, h]
  return [
    ...Array.from({ length: bottomSteps + 1 }, (_, i) => -h + (k.bottom * i) / bottomSteps),
    ...Array.from({ length: topSteps + 1 }, (_, i) => h - k.top + (k.top * i) / topSteps),
  ]
}

/** A convex part, with the directions the overlap test has to try. */
export interface Solid { points: Vec3[]; normals: Vec3[]; edges: Vec3[] }

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
export const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x })
export const unit = (a: Vec3): Vec3 | null => {
  const l = Math.hypot(a.x, a.y, a.z)
  return l < 1e-6 ? null : { x: a.x / l, y: a.y / l, z: a.z / l }
}
/** Unit directions without repeats, treating opposite directions as the same. */
function directions(list: Vec3[]): Vec3[] {
  const out: Vec3[] = []
  for (const v of list) {
    const u = unit(v)
    if (u && !out.some((o) => Math.abs(o.x * u.x + o.y * u.y + o.z * u.z) > 1 - 1e-9)) out.push(u)
  }
  return out
}

/** A solid between two outlines with matching corners. */
export function loft(a: Vec3[], b: Vec3[]): Solid {
  const n = a.length, normals: Vec3[] = [], edges: Vec3[] = []
  for (const ring of [a, b])
    for (let i = 1; i < n - 1; i++) normals.push(cross(sub(ring[i], ring[0]), sub(ring[i + 1], ring[0])))
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    normals.push(cross(sub(a[j], a[i]), sub(b[i], a[i])), cross(sub(b[j], b[i]), sub(a[j], b[j])))
    edges.push(sub(a[j], a[i]), sub(b[j], b[i]), sub(b[i], a[i]))
  }
  return { points: [...a, ...b], normals: directions(normals), edges: directions(edges) }
}

const cache = new WeakMap<MonitorSpec, Solid[]>()
/** Convex parts that make up the body, in the unrotated body frame. */
export function bodySolids(spec: MonitorSpec): Solid[] {
  let out = cache.get(spec)
  if (out) return out
  out = []
  const { arc } = calculatedSize(spec), k = backShape(spec), r = spec.curveRadiusMm
  const n = r !== null ? CURVE_SEGMENTS : k.slab ? 1 : FLAT_SEGMENTS
  const front = (s: number) => (r === null ? { x: s, z: 0 } : { x: r * Math.sin(s / r), z: r * (1 - Math.cos(s / r)) })
  const levels = backLevels(spec, 3, 1)
  for (let i = 0; i < n; i++) {
    const s0 = -arc / 2 + (arc * i) / n, s1 = -arc / 2 + (arc * (i + 1)) / n
    for (let j = 1; j < levels.length; j++) {
      const ring = [[s0, levels[j - 1]], [s1, levels[j - 1]], [s1, levels[j]], [s0, levels[j]]]
      out.push(loft(
        ring.map(([s, y]) => ({ ...front(s), y })),
        ring.map(([s, y]) => { const f = front(s); return { x: f.x, y, z: f.z - backDepth(spec, s, y) } }),
      ))
    }
  }
  if (k.hub) {
    const ring = (radius: number, z: number) => Array.from({ length: 12 }, (_, i) =>
      ({ x: radius * Math.cos((i * Math.PI) / 6), y: radius * Math.sin((i * Math.PI) / 6), z }))
    out.push(loft(ring(k.hub.diameterMm / 2, -k.hub.fromMm), ring(k.hub.tipDiameterMm / 2, -spec.bodyDepthMm)))
  }
  cache.set(spec, out)
  return out
}

/** Base outline around its own center, as seen from above. +z is toward the viewer. */
export function basePlan(spec: MonitorSpec): { x: number; z: number }[] {
  const s = spec.stand
  if (!s) return []
  return (s.basePlan ?? [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]).map(([x, z]) => ({ x: x * s.baseWidthMm, z: z * s.baseDepthMm }))
}

/** Inner edge of a strip-shaped base, point for point with basePlan. Null for a full plate. */
function innerPlan(spec: MonitorSpec) {
  const band = spec.stand?.baseBandMm
  if (!band) return null
  const p = basePlan(spec)
  return p.map((q, i) => {
    const a = p[Math.max(0, i - 1)], b = p[Math.min(p.length - 1, i + 1)]
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1
    let n = { x: (b.z - a.z) / l, z: (a.x - b.x) / l }
    // Point toward the middle of the open side.
    const mid = { x: (p[0].x + p[p.length - 1].x) / 2, z: (p[0].z + p[p.length - 1].z) / 2 }
    if (n.x * (mid.x - q.x) + n.z * (mid.z - q.z) < 0) n = { x: -n.x, z: -n.z }
    return { x: q.x + n.x * band, z: Math.min(q.z + n.z * band, spec.stand!.baseDepthMm / 2) }
  })
}

/** The whole base outline, including the inner edge of a strip. */
export function baseOutline(spec: MonitorSpec) {
  return [...basePlan(spec), ...(innerPlan(spec) ?? []).reverse()]
}

/** Convex pieces of the base for the overlap test. */
export function basePieces(spec: MonitorSpec): { x: number; z: number }[][] {
  const p = basePlan(spec), inner = innerPlan(spec)
  return inner ? p.slice(1).map((q, i) => [p[i], q, inner[i + 1], inner[i]]) : [p]
}

/** The column and arm for one height setting. z is measured from the front face, y from the desk. */
export function standColumn(spec: MonitorSpec, m: Pick<MonitorState, 'y'>) {
  const s = spec.stand!, c = s.column
  if (!c) {
    const z = -spec.bodyDepthMm - 12.5
    return { width: 50, depth: 25, height: m.y, topZ: z, footZ: z, arm: null }
  }
  const top = m.y + calculatedSize(spec).height / 2
  const t = s.maxTopMm > s.minTopMm ? clamp((top - s.minTopMm) / (s.maxTopMm - s.minTopMm), 0, 1) : 0
  const height = c.minHeightMm + (c.maxHeightMm - c.minHeightMm) * t
  const attach = m.y + c.armYMm
  const joint = Math.min(c.jointMm ?? attach, height - c.armHeightMm / 2)
  const zAt = (y: number) => -(c.footBehindMm + (c.topBehindMm - c.footBehindMm) * clamp(y / height, 0, 1))
  return {
    width: c.widthMm, depth: c.depthMm, height, topZ: -c.topBehindMm, footZ: -c.footBehindMm,
    arm: { width: c.armWidthMm, height: c.armHeightMm, from: { y: joint, z: zAt(joint) }, to: { y: attach, z: -spec.bodyDepthMm } },
  }
}
