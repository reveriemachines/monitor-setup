import { armReaches } from './arm'
import { findMonitor, heightOverlap, positionForEdge, sideEdge, specOf, viewedBezel, viewedSize } from './geometry'
import { MAX_X, MAX_Z, round1 } from './limits'
import { heightRange, replaceMonitor } from './placement'
import type { Catalog, Layout, MonitorSpec, MonitorState, Vec3 } from './types'

export const SNAP_MM = 40
export const SNAP_PX = 10

export interface Guide { label: string; from: Vec3; to: Vec3 }
export interface SnapResult { layout: Layout; guides: Guide[] }

interface Candidate {
  /** Order in the spec's table, for ties. */
  rank: number
  distance: number
  to: Partial<Vec3>
  guide: Guide
  stackDepth?: (x: number) => number
}

/** Top and bottom of the active area in world height, as if tilt were 0. */
export function activeSpan(spec: MonitorSpec, m: MonitorState) {
  const { halfH } = viewedSize(spec, m.orientation)
  return {
    top: m.y + halfH - viewedBezel(spec, m.orientation, 'top'),
    bottom: m.y - halfH + viewedBezel(spec, m.orientation, 'bottom'),
  }
}

const best = (list: Candidate[]) =>
  list.reduce<Candidate | null>((a, b) => {
    if (!a || b.distance < a.distance - 1e-6) return b
    return Math.abs(b.distance - a.distance) <= 1e-6 && b.rank < a.rank ? b : a
  }, null)

/**
 * Snaps a monitor that has just been moved. `axes` says which directions the change controls. `toPx` converts a move
 * between two positions into screen pixels, so this stays independent of the renderer.
 */
export function snapMonitor(
  catalog: Catalog, layout: Layout, uid: number, axes: { x: boolean; y: boolean }, toPx: (from: Vec3, to: Vec3) => number,
): SnapResult {
  const m = findMonitor(layout, uid)
  if (!m) return { layout, guides: [] }
  const spec = specOf(catalog, m)
  const range = heightRange(spec, m.mode, m.orientation, m.tilt)
  const others = layout.monitors.filter((o) => o.uid !== uid)
  const inReach = (at: MonitorState) => !at.arm || armReaches(spec, at, at.arm, layout.desk)
  const horizontal: Candidate[] = []
  const vertical: Candidate[] = []

  const offer = (list: Candidate[], rank: number, to: Partial<Vec3>, guide: Guide, stackDepth?: Candidate['stackDepth']) => {
    const target = { x: to.x ?? m.x, y: to.y ?? m.y, z: to.z ?? m.z }
    if (Math.abs(target.x) > MAX_X || Math.abs(target.z) > MAX_Z) return
    if (to.y !== undefined && (target.y < range.min - 0.05 || target.y > range.max + 0.05)) return
    if (!inReach({ ...m, ...target })) return
    const distance = Math.hypot(target.x - m.x, target.y - m.y, target.z - m.z)
    if (distance <= SNAP_MM && toPx(m, target) <= SNAP_PX) list.push({ rank, distance, to, guide, stackDepth })
  }

  if (axes.x) {
    for (const o of others) {
      const os = specOf(catalog, o)
      if (heightOverlap(spec, m, os, o) > 0) {
        for (const [mine, theirs] of [['left', 'right'], ['right', 'left']] as const) {
          const at = sideEdge(os, o, theirs)
          const top = Math.max(m.y + viewedSize(spec, m.orientation).halfH, o.y + viewedSize(os, o.orientation).halfH) + 40
          offer(horizontal, 0, positionForEdge(spec, m, mine, at),
            { label: 'Side edges joined', from: { ...at, y: 0 }, to: { ...at, y: top } })
        }
      }
      offer(horizontal, 3, { x: o.x },
        { label: 'Centers aligned', from: { x: o.x, y: Math.min(o.y, m.y), z: o.z }, to: { x: o.x, y: Math.max(o.y, m.y), z: o.z } })
    }
    offer(horizontal, 4, { x: 0 }, { label: 'Desk center', from: { x: 0, y: 0, z: m.z }, to: { x: 0, y: m.y, z: m.z } })
  }

  if (axes.y) {
    const mine = activeSpan(spec, m)
    const v = viewedSize(spec, m.orientation)
    for (const o of others) {
      const os = specOf(catalog, o)
      const ov = viewedSize(os, o.orientation)
      const overlapW = Math.min(sideEdge(spec, m, 'right').x, sideEdge(os, o, 'right').x) - Math.max(sideEdge(spec, m, 'left').x, sideEdge(os, o, 'left').x)
      if (m.mode === 'mount' && Math.abs(m.angle - o.angle) <= 1 && overlapW > 0) {
        // Bring the dragged front face into the other monitor's front plane.
        const a = (o.angle * Math.PI) / 180
        const dz = ov.topZ - v.topZ
        const stackDepth = (x: number) => Math.abs(o.angle) < 89 ? o.z + (dz - (x - o.x) * Math.sin(a)) / Math.cos(a) : m.z
        for (const above of [true, false]) {
          const y = above ? o.y + ov.halfH + v.halfH : o.y - ov.halfH - v.halfH
          const edgeY = above ? o.y + ov.halfH : o.y - ov.halfH
          offer(vertical, 1, { y, z: stackDepth(m.x) }, {
            label: above ? 'Stacked on top' : 'Stacked below',
            from: { ...sideEdge(os, o, 'left'), y: edgeY }, to: { ...sideEdge(os, o, 'right'), y: edgeY },
          }, stackDepth)
        }
      }
      const theirs = activeSpan(os, o)
      const line = (y: number, label: string): Guide => {
        const xs = [sideEdge(spec, m, 'left'), sideEdge(spec, m, 'right'), sideEdge(os, o, 'left'), sideEdge(os, o, 'right')]
        const lo = xs.reduce((p, q) => (q.x < p.x ? q : p)), hi = xs.reduce((p, q) => (q.x > p.x ? q : p))
        return { label, from: { ...lo, y }, to: { ...hi, y } }
      }
      offer(vertical, 2, { y: m.y + theirs.top - mine.top }, line(theirs.top, 'Screen tops aligned'))
      offer(vertical, 2, { y: m.y + theirs.bottom - mine.bottom }, line(theirs.bottom, 'Screen bottoms aligned'))
      const mid = (theirs.top + theirs.bottom) / 2
      offer(vertical, 2, { y: m.y + mid - (mine.top + mine.bottom) / 2 }, line(mid, 'Screen centers aligned'))
    }
  }

  const h = best(horizontal)
  const v = best(vertical)
  let used = [h, v].filter((c) => c !== null)
  if (h && v?.stackDepth) {
    // A horizontal snap changes the depth needed to stay in an angled screen's plane.
    // Recheck limits, reach and snap distance at the final horizontal position.
    const combine = (side: Candidate): Candidate[] => {
      const x = round1(side.to.x!), z = v.stackDepth!(x)
      if (side.to.z !== undefined && Math.abs(side.to.z - z) > 0.1) return []
      const matches: Candidate[] = []
      offer(matches, v.rank, { x, y: v.to.y, z }, v.guide)
      return matches.length ? [side, matches[0]] : []
    }
    used = combine(h)
    if (!used.length && h.distance <= v.distance) {
      const other = best(vertical.filter((c) => !c.stackDepth))
      used = other ? [h, other] : [h]
    } else if (!used.length) {
      const other = best(horizontal.filter((c) => c.to.z === undefined))
      if (other && other !== h) used = combine(other)
      if (!used.length) used = [v]
    }
  }
  if (!used.length) return { layout, guides: [] }
  const to: Partial<Vec3> = Object.assign({}, ...used.map((c) => c.to))
  const next: MonitorState = {
    ...m,
    x: round1(to.x ?? m.x),
    y: Math.min(range.max, Math.max(range.min, round1(to.y ?? m.y))),
    z: round1(to.z ?? m.z),
  }
  // Two snaps can each be in reach of an arm and not both at once.
  if (!inReach(next)) return { layout, guides: [] }
  return { layout: replaceMonitor(layout, next), guides: used.map((c) => c.guide) }
}
