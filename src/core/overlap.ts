import { armPose, CLAMP, LINK, NECK_MM, PLATE_MM, PLATE_WIDTH, POST_RADIUS } from './arm'
import { baseCorners, baseParts, rotate, specOf, toWorld } from './geometry'
import { bodySolids, cross, loft, STAND_BASE_HEIGHT, standColumn, unit, type Solid } from './shape'
import type { Catalog, Desk, Layout, MonitorSpec, MonitorState, Vec3 } from './types'

/** Touching or rounding contact up to this depth isn't overlap. */
export const OVERLAP_MM = 1

interface Box { min: Vec3; max: Vec3 }
interface Convex extends Solid, Box { pivot?: boolean }

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z

function boxOf(points: Vec3[]): Box {
  const min = { x: Infinity, y: Infinity, z: Infinity }, max = { x: -Infinity, y: -Infinity, z: -Infinity }
  for (const p of points) for (const k of ['x', 'y', 'z'] as const) {
    if (p[k] < min[k]) min[k] = p[k]
    if (p[k] > max[k]) max[k] = p[k]
  }
  return { min, max }
}
const convex = (s: Solid): Convex => ({ ...s, ...boxOf(s.points) })
const boxesMeet = (a: Box, b: Box) => (['x', 'y', 'z'] as const)
  .every((k) => Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k]) > OVERLAP_MM)

const bodyParts = (spec: MonitorSpec, m: MonitorState): Convex[] => bodySolids(spec).map((s) => convex({
  points: s.points.map((p) => toWorld(p, m)),
  normals: s.normals.map((v) => rotate(v, m)),
  edges: s.edges.map((v) => rotate(v, m)),
}))

function standParts(spec: MonitorSpec, m: MonitorState): Convex[] {
  if (m.mode !== 'stand' || !spec.stand) return []
  const c = standColumn(spec, m), turn = { angle: m.angle, tilt: 0, orientation: 0 as const }
  const ring = (y: number, z: number) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => {
    const p = rotate({ x: (sx * c.width) / 2, y: 0, z: z + (sz * c.depth) / 2 }, turn)
    return { x: m.x + p.x, y, z: m.z + p.z }
  })
  return [
    ...baseParts(spec, m).map((base) => loft(base.map(({ x, z }) => ({ x, y: 0, z })), base.map(({ x, z }) => ({ x, y: STAND_BASE_HEIGHT, z })))),
    loft(ring(0, c.footZ), ring(c.height, c.topZ)),
  ].map(convex)
}

// Approximate round hardware with 12 sides. Use the same attachment points as the scene.
const circle = Array.from({ length: 12 }, (_, i) => [Math.cos(i * Math.PI / 6), Math.sin(i * Math.PI / 6)])
const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]]

function mountParts(spec: MonitorSpec, m: MonitorState, desk: Desk): Convex[] {
  if (m.mode !== 'mount') return []
  const plate = (depth: number) => corners.map(([u, v]) =>
    toWorld({ x: u * PLATE_WIDTH / 2, y: v * PLATE_WIDTH / 2, z: -spec.bodyDepthMm - depth }, m))
  const parts: Convex[] = [convex(loft(plate(0), plate(PLATE_MM)))]
  if (!m.arm) return parts

  const { post, elbow, end } = armPose(spec, m, desk)
  const neck = (depth: number) => circle.map(([u, v]) =>
    toWorld({ x: u * 15, y: v * 15, z: -spec.bodyDepthMm - PLATE_MM - depth }, m))
  const cylinder = (at: Vec3, radius: number, bottom: number, top: number) => {
    const ring = (y: number) => circle.map(([u, v]) => ({ x: at.x + radius * u, y, z: at.z + radius * v }))
    return convex(loft(ring(bottom), ring(top)))
  }
  const link = (a: Vec3, b: Vec3) => {
    const scale = LINK.width / (2 * Math.hypot(b.x - a.x, b.z - a.z))
    const ring = (p: Vec3) => corners.map(([u, v]) => ({
      x: p.x + (b.z - a.z) * scale * u, y: p.y + LINK.height / 2 * v, z: p.z - (b.x - a.x) * scale * u,
    }))
    return convex(loft(ring(a), ring(b)))
  }
  const clamp = (y: number) => corners.map(([u, v]) => ({
    x: post.x + CLAMP.width / 2 * u, y, z: post.z + CLAMP.offset + CLAMP.depth / 2 * v,
  }))
  parts.push(
    convex(loft(neck(0), neck(NECK_MM))),
    cylinder(end, 21, end.y - 27, end.y + 27),
    link({ ...elbow, y: end.y }, end),
    cylinder(elbow, 25, elbow.y - 17, end.y + 17),
    // Partners intentionally meet at the clamp, post, collars and lower link roots.
    { ...link(post, elbow), pivot: true },
    { ...cylinder(post, 27, post.y - 18, post.y + 18), pivot: true },
    { ...cylinder(post, POST_RADIUS, 0, post.y), pivot: true },
    { ...convex(loft(clamp(0), clamp(CLAMP.height))), pivot: true },
  )
  return parts
}

/** Separating-axis test: true when the shapes intersect by more than OVERLAP_MM on every axis. */
function intersects(a: Convex, b: Convex): boolean {
  if (!boxesMeet(a, b)) return false
  const separates = (axis: Vec3 | null) => {
    if (!axis) return false
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity
    for (const p of a.points) { const d = dot(p, axis); if (d < a0) a0 = d; if (d > a1) a1 = d }
    for (const p of b.points) { const d = dot(p, axis); if (d < b0) b0 = d; if (d > b1) b1 = d }
    return Math.min(a1 - b0, b1 - a0) <= OVERLAP_MM
  }
  if (a.normals.some(separates) || b.normals.some(separates)) return false
  for (const e of a.edges) for (const f of b.edges) if (separates(unit(cross(e, f)))) return false
  return true
}

/** `hardware` means only plates or arms are involved on at least one side: the bodies and stands are clear of each other. */
export interface OverlapWarning { kind: 'overlap'; a: number; b: number; hardware: boolean }
export interface StandWarning { kind: 'stand'; uid: number; side: 'left' | 'right' | 'front' | 'back'; mm: number }
export type Warning = OverlapWarning | StandWarning

export function findOverlaps(catalog: Catalog, layout: Layout): OverlapWarning[] {
  const parts = layout.monitors.map((m) => {
    const spec = specOf(catalog, m)
    return { own: [...bodyParts(spec, m), ...standParts(spec, m)], mount: mountParts(spec, m, layout.desk) }
  })
  const boxes = parts.map(({ own, mount }) => boxOf([...own, ...mount].flatMap((p) => [p.min, p.max])))
  const out: OverlapWarning[] = []
  for (let i = 0; i < parts.length; i++)
    for (let j = i + 1; j < parts.length; j++) {
      if (!boxesMeet(boxes[i], boxes[j])) continue
      const shared = layout.monitors[i].arm?.with === layout.monitors[j].uid
      const meet = (ps: Convex[], qs: Convex[]) => ps.some((p) => qs.some((q) => !(shared && p.pivot && q.pivot) && intersects(p, q)))
      const a = parts[i], b = parts[j], direct = meet(a.own, b.own)
      if (direct || meet(a.own, b.mount) || meet(a.mount, b.own) || meet(a.mount, b.mount))
        out.push({ kind: 'overlap', a: layout.monitors[i].uid, b: layout.monitors[j].uid, hardware: !direct })
    }
  return out
}

/** Stand bases that reach past the desk (WARN-5). Bodies past the desk are overhang, not a warning. */
export function findStandWarnings(catalog: Catalog, layout: Layout): StandWarning[] {
  const w = layout.desk.width / 2, d = layout.desk.depth / 2
  return layout.monitors.flatMap((m) => {
    if (m.mode !== 'stand') return []
    const c = baseCorners(specOf(catalog, m), m)
    const past = {
      left: -w - Math.min(...c.map((p) => p.x)), right: Math.max(...c.map((p) => p.x)) - w,
      back: -d - Math.min(...c.map((p) => p.z)), front: Math.max(...c.map((p) => p.z)) - d,
    }
    return (['left', 'right', 'front', 'back'] as const)
      .filter((side) => past[side] > 0.05)
      .map((side) => ({ kind: 'stand' as const, uid: m.uid, side, mm: past[side] }))
  })
}

export const findWarnings = (catalog: Catalog, layout: Layout): Warning[] =>
  [...findOverlaps(catalog, layout), ...findStandWarnings(catalog, layout)]

export const standWarningText = (w: StandWarning) =>
  `Stand is ${Math.max(1, Math.round(w.mm))} mm past the ${w.side} edge of the desk.`
