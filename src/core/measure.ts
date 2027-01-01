import { bodyBounds, frontProfile, isPortrait, rotate, specOf, toWorld, viewedBezel, viewedSize } from './geometry'
import { calculatedSize } from './catalog'
import { findOverlaps, type OverlapWarning } from './overlap'
import { layoutBounds } from './placement'
import type { Catalog, Layout, MonitorSpec, MonitorState, Side, Vec3 } from './types'

export type Unit = 'in' | 'cm'

export const defaultUnit = (locale: string | undefined): Unit => {
  try {
    return locale && new Intl.Locale(locale).region === 'US' ? 'in' : 'cm'
  } catch {
    return 'cm'
  }
}

export const formatLength = (mm: number, unit: Unit) => {
  const v = (mm / (unit === 'in' ? 25.4 : 10)).toFixed(1)
  return `${v === '-0.0' ? '0.0' : v} ${unit}`
}

/** Kilograms with centimeters, pounds with inches. */
export const formatWeight = (kg: number, unit: Unit) => (unit === 'in' ? `${(kg / 0.45359237).toFixed(1)} lb` : `${kg.toFixed(1)} kg`)

/** The maker's weights in words, or null for placeholders. */
export function weightText({ weight: w }: MonitorSpec, unit: Unit): string | null {
  if (!w) return null
  const parts = [w.withoutStandKg !== null && `${formatWeight(w.withoutStandKg, unit)} without stand`, w.withStandKg !== null && `${formatWeight(w.withStandKg, unit)} with stand`].filter(Boolean)
  return parts.length ? parts.join(', ') : 'not confirmed'
}

/**
 * Reads a typed slider value: millimeters for a length, degrees for '°'. A plain number uses the unit on screen,
 * and 'cm', 'mm', 'in' or a double quote sets another. 'back', 'left' or 'down' make it negative. Null if it can't be read.
 */
export function parseEntry(text: string, unit: Unit | '°'): number | null {
  const found = /^([+\-−]?)\s*(\d+(?:[.,]\d*)?|[.,]\d+)\s*(cm|mm|in|"|″|°)?\s*(back|left|down|front|forward|right|up)?$/i.exec(text.trim())
  if (!found) return null
  const [, sign, digits, suffix, word] = found
  const typed = suffix?.toLowerCase().replace(/["″]/, 'in')
  if (typed && (typed === '°') !== (unit === '°')) return null
  const scale = { mm: 1, cm: 10, in: 25.4, '°': 1 }[(typed ?? unit) as 'mm' | Unit | '°']
  const negative = word ? /back|left|down/i.test(word) : sign !== '' && sign !== '+'
  return Number(digits.replace(',', '.')) * scale * (negative ? -1 : 1) + 0
}

export interface Gap {
  kind: 'side' | 'stacked'
  /** Side by side: left then right. Stacked: lower then upper. */
  a: number
  b: number
  overlapping: boolean
  body: number
  screen: number
  /** Closest points on the two facing edges, for dimension lines. */
  from: Vec3
  to: Vec3
}

export interface Measurements {
  width: number
  height: number
  overhangLeft: number
  overhangRight: number
  gaps: Gap[]
}

const NEIGHBOR_OVERLAP = 50
const NEIGHBOR_DISTANCE = 500

const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z })
const dot = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z
const along = (a: Vec3, d: Vec3, t: number): Vec3 => ({ x: a.x + d.x * t, y: a.y + d.y * t, z: a.z + d.z * t })
const unitClamp = (v: number) => Math.min(1, Math.max(0, v))

/** Closest points between two segments. */
function closest(p1: Vec3, q1: Vec3, p2: Vec3, q2: Vec3) {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2)
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r), c = dot(d1, r), b = dot(d1, d2)
  const denom = a * e - b * b
  let s: number
  if (denom > 1e-9 * a * e) s = unitClamp((b * f - c * e) / denom)
  else {
    // Parallel: use the middle of the shared stretch so dimension lines sit in a sensible place.
    const t0 = dot(sub(p2, p1), d1) / a, t1 = dot(sub(q2, p1), d1) / a
    s = unitClamp((Math.max(0, Math.min(t0, t1)) + Math.min(1, Math.max(t0, t1))) / 2)
  }
  let t = (b * s + f) / e
  if (t < 0 || t > 1) { t = unitClamp(t); s = unitClamp((b * t - c) / a) }
  const from = along(p1, d1, s), to = along(p2, d2, t), g = sub(from, to)
  return { from, to, distance: Math.hypot(g.x, g.y, g.z) }
}

/** A front edge as the viewer sees it, as a line of world points. */
function frontEdge(spec: MonitorSpec, m: MonitorState, side: Side): Vec3[] {
  const { width, height, sagitta } = calculatedSize(spec)
  const w = width / 2, h = height / 2
  const order: Side[] = ['top', 'right', 'bottom', 'left']
  const own = order[(order.indexOf(side) - m.orientation / 90 + 4) % 4]
  const curvedEdge = own === 'top' || own === 'bottom'
  if (curvedEdge) {
    const y = own === 'top' ? h : -h
    // A curved monitor in portrait uses its bounding box for side edges, the same as snapping does.
    if (isPortrait(m.orientation)) return [{ x: -w, y, z: sagitta }, { x: w, y, z: sagitta }].map((p) => toWorld(p, m))
    return frontProfile(spec, 24).map(({ x, z }) => toWorld({ x, y, z }, m))
  }
  const x = own === 'left' ? -w : w
  return [{ x, y: -h, z: sagitta }, { x, y: h, z: sagitta }].map((p) => toWorld(p, m))
}

function edgeGap(a: Vec3[], b: Vec3[]) {
  let best = { from: a[0], to: b[0], distance: Infinity }
  for (let i = 1; i < a.length; i++)
    for (let j = 1; j < b.length; j++) {
      const c = closest(a[i - 1], a[i], b[j - 1], b[j])
      if (c.distance < best.distance - 1e-9) best = c
    }
  return best
}

export function measure(catalog: Catalog, layout: Layout, overlaps = findOverlaps(catalog, layout)): Measurements {
  const all = layoutBounds(catalog, layout)
  if (!all) return { width: 0, height: 0, overhangLeft: 0, overhangRight: 0, gaps: [] }
  const half = layout.desk.width / 2
  return {
    width: all.maxX - all.minX,
    height: all.maxY,
    overhangLeft: Math.max(0, -half - all.minX),
    overhangRight: Math.max(0, all.maxX - half),
    gaps: findGaps(catalog, layout, overlaps),
  }
}

export const heightOffDesk = (catalog: Catalog, m: MonitorState) => bodyBounds(specOf(catalog, m), m).minY

export function findGaps(catalog: Catalog, layout: Layout, found: OverlapWarning[] = findOverlaps(catalog, layout)): Gap[] {
  const list = layout.monitors.map((m) => {
    const spec = specOf(catalog, m)
    return { m, spec, b: bodyBounds(spec, m), v: viewedSize(spec, m.orientation), right: rotate({ x: 1, y: 0, z: 0 }, { angle: m.angle, tilt: 0, orientation: 0 }) }
  })
  type Item = (typeof list)[number]
  // Arms and plates can touch while the screens are apart. The gap between the screens is still worth showing then.
  const overlaps = new Set(found.filter((o) => !o.hardware).map((o) => `${o.a}-${o.b}`))
  const overlapping = (p: Item, q: Item) => overlaps.has(`${p.m.uid}-${q.m.uid}`) || overlaps.has(`${q.m.uid}-${p.m.uid}`)
  const shared = (lo1: number, hi1: number, lo2: number, hi2: number) => Math.min(hi1, hi2) - Math.max(lo1, lo2)
  const gaps: Gap[] = []

  const sideGap = (l: Item, r: Item) => {
    // The pair faces each other only if r really sits to the right of l, seen along their shared direction.
    const axis = { x: l.right.x + r.right.x, y: 0, z: l.right.z + r.right.z }
    const len = Math.hypot(axis.x, axis.z)
    if (len < 1e-6) return null
    const apart = dot(sub(r.m, l.m), axis) / len
    if (apart < 0.5 * (l.v.halfW + r.v.halfW)) return null
    const g = edgeGap(frontEdge(l.spec, l.m, 'right'), frontEdge(r.spec, r.m, 'left'))
    return g.distance <= NEIGHBOR_DISTANCE ? { ...g, l, r } : null
  }

  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const p = list[i], q = list[j]
      const inHeight = shared(p.b.minY, p.b.maxY, q.b.minY, q.b.maxY)
      if (inHeight >= NEIGHBOR_OVERLAP) {
        const g = [sideGap(p, q), sideGap(q, p)].filter((x) => x !== null).sort((x, y) => x.distance - y.distance)[0]
        if (!g) continue
        const dx = g.to.x - g.from.x, dz = g.to.z - g.from.z, len2 = dx * dx + dz * dz
        const lo = Math.max(p.b.minY, q.b.minY), hi = Math.min(p.b.maxY, q.b.maxY)
        const between = list.some((c) => {
          if (c === p || c === q || len2 < 25 || shared(lo, hi, c.b.minY, c.b.maxY) < 1) return false
          const cx = c.m.x - g.from.x, cz = c.m.z - g.from.z
          const t = (cx * dx + cz * dz) / len2
          return t > 0 && t < 1 && Math.abs(cx * dz - cz * dx) / Math.sqrt(len2) <= 250
        })
        if (between) continue
        const bezels = viewedBezel(g.l.spec, g.l.m.orientation, 'right') + viewedBezel(g.r.spec, g.r.m.orientation, 'left')
        gaps.push({ kind: 'side', a: g.l.m.uid, b: g.r.m.uid, overlapping: overlapping(p, q), body: g.distance, screen: g.distance + bezels, from: g.from, to: g.to })
      } else if (shared(p.b.minX, p.b.maxX, q.b.minX, q.b.maxX) >= NEIGHBOR_OVERLAP) {
        const [lower, upper] = p.m.y <= q.m.y ? [p, q] : [q, p]
        const g = edgeGap(frontEdge(lower.spec, lower.m, 'top'), frontEdge(upper.spec, upper.m, 'bottom'))
        if (g.distance > NEIGHBOR_DISTANCE) continue
        const between = list.some((c) => c !== p && c !== q && c.m.y > lower.b.maxY && c.m.y < upper.b.minY &&
          shared(Math.max(p.b.minX, q.b.minX), Math.min(p.b.maxX, q.b.maxX), c.b.minX, c.b.maxX) > 1)
        if (between) continue
        const bezels = viewedBezel(lower.spec, lower.m.orientation, 'top') + viewedBezel(upper.spec, upper.m.orientation, 'bottom')
        gaps.push({ kind: 'stacked', a: lower.m.uid, b: upper.m.uid, overlapping: overlapping(p, q), body: g.distance, screen: g.distance + bezels, from: g.from, to: g.to })
      }
    }
  }
  return gaps
}
