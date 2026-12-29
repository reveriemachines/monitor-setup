import { baseCorners, frontProfile, rotate, specOf, STAND_BASE_HEIGHT, STAND_COLUMN, toWorld } from './geometry'
import { calculatedSize } from './catalog'
import type { Catalog, Layout, MonitorSpec, MonitorState, Vec3 } from './types'

/** Touching or rounding contact up to this depth isn't overlap. */
export const OVERLAP_MM = 1
/** 24 keeps the 49-inch 1000R curve within 0.32 mm. 12 would be off by more than OVERLAP_MM. */
export const CURVE_SEGMENTS = 24

interface Convex { points: Vec3[]; normals: Vec3[]; edges: Vec3[]; min: Vec3; max: Vec3 }

const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x })
const unit = (a: Vec3): Vec3 | null => {
  const l = Math.hypot(a.x, a.y, a.z)
  return l < 1e-6 ? null : { x: a.x / l, y: a.y / l, z: a.z / l }
}

function convex(points: Vec3[], edges: Vec3[]): Convex {
  const e = edges.map((v) => unit(v)!)
  const normals = [cross(e[0], e[1]), cross(e[1], e[2]), cross(e[2], e[0])].map((v) => unit(v)!)
  const pick = (f: (...n: number[]) => number): Vec3 =>
    ({ x: f(...points.map((p) => p.x)), y: f(...points.map((p) => p.y)), z: f(...points.map((p) => p.z)) })
  return { points, normals, edges: e, min: pick(Math.min), max: pick(Math.max) }
}

function bodyParts(spec: MonitorSpec, m: MonitorState): Convex[] {
  const h = calculatedSize(spec).height / 2
  const profile = frontProfile(spec, CURVE_SEGMENTS)
  return profile.slice(1).map((b, i) => {
    const a = profile[i]
    const points = [a, b].flatMap(({ x, z }) => [-h, h].flatMap((y) => [
      toWorld({ x, y, z }, m), toWorld({ x, y, z: z - spec.bodyDepthMm }, m),
    ]))
    return convex(points, [
      rotate({ x: b.x - a.x, y: 0, z: b.z - a.z }, m), rotate({ x: 0, y: 1, z: 0 }, m), rotate({ x: 0, y: 0, z: 1 }, m),
    ])
  })
}

function standParts(spec: MonitorSpec, m: MonitorState): Convex[] {
  if (m.mode !== 'stand' || !spec.stand) return []
  const turn = { angle: m.angle, tilt: 0, orientation: 0 as const }
  const edges = [{ x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }].map((v) => rotate(v, turn))
  const base = baseCorners(spec, m).flatMap(({ x, z }) => [{ x, y: 0, z }, { x, y: STAND_BASE_HEIGHT, z }])
  const column = [-0.5, 0.5].flatMap((sx) => [0, 1].flatMap((sz) => [0, m.y].map((y) => {
    const p = rotate({ x: sx * STAND_COLUMN.width, y: 0, z: -spec.bodyDepthMm - sz * STAND_COLUMN.depth }, turn)
    return { x: m.x + p.x, y, z: m.z + p.z }
  })))
  return [convex(base, edges), convex(column, edges)]
}

/** Separating-axis test: true when the shapes intersect by more than OVERLAP_MM on every axis. */
function intersects(a: Convex, b: Convex): boolean {
  for (const k of ['x', 'y', 'z'] as const)
    if (Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k]) <= OVERLAP_MM) return false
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

export interface OverlapWarning { kind: 'overlap'; a: number; b: number }
export interface StandWarning { kind: 'stand'; uid: number; side: 'left' | 'right' | 'front' | 'back'; mm: number }
export type Warning = OverlapWarning | StandWarning

export function findOverlaps(catalog: Catalog, layout: Layout): OverlapWarning[] {
  const parts = layout.monitors.map((m) => {
    const spec = specOf(catalog, m)
    return [...bodyParts(spec, m), ...standParts(spec, m)]
  })
  const out: OverlapWarning[] = []
  for (let i = 0; i < parts.length; i++)
    for (let j = i + 1; j < parts.length; j++)
      if (parts[i].some((p) => parts[j].some((q) => intersects(p, q))))
        out.push({ kind: 'overlap', a: layout.monitors[i].uid, b: layout.monitors[j].uid })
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
