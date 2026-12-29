import * as THREE from 'three'
import { calculatedSize } from '../core/catalog'
import type { MonitorSpec } from '../core/types'

const CURVE_STEPS = 64
type P = [number, number, number]

class Builder {
  position: number[] = []
  normal: number[] = []
  uv: number[] = []
  /** Adds a quad, given in order around its outline, facing along its normals. */
  quad(p: [P, P, P, P], n: [P, P, P, P], uv: [number, number][] = [[0, 0], [0, 0], [0, 0], [0, 0]]) {
    const u = new THREE.Vector3(...p[1]).sub(new THREE.Vector3(...p[0]))
    const v = new THREE.Vector3(...p[2]).sub(new THREE.Vector3(...p[0]))
    const order = u.cross(v).dot(new THREE.Vector3(...n[0])) >= 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]
    for (const i of order) { this.position.push(...p[i]); this.normal.push(...n[i]); this.uv.push(...uv[i]) }
  }
  build() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    return g
  }
}

function shape(spec: MonitorSpec, grow = 0) {
  const { arc, height } = calculatedSize(spec)
  const r = spec.curveRadiusMm
  const half = arc / 2 + grow
  const at = (s: number, y: number, dz: number): P => (r === null ? [s, y, dz] : [r * Math.sin(s / r), y, r * (1 - Math.cos(s / r)) + dz])
  const facing = (s: number, sign: 1 | -1): P => (r === null ? [0, 0, sign] : [-sign * Math.sin(s / r), 0, sign * Math.cos(s / r)])
  const steps = (s0: number, s1: number) => {
    const n = r === null ? 1 : Math.max(1, Math.ceil(((s1 - s0) / arc) * CURVE_STEPS))
    return Array.from({ length: n + 1 }, (_, i) => s0 + ((s1 - s0) * i) / n)
  }
  const sheet = (b: Builder, s0: number, s1: number, y0: number, y1: number, dz: number, sign: 1 | -1) => {
    const list = steps(s0, s1)
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], c = list[i]
      const ua = (a - s0) / (s1 - s0), uc = (c - s0) / (s1 - s0)
      b.quad([at(a, y0, dz), at(c, y0, dz), at(c, y1, dz), at(a, y1, dz)],
        [facing(a, sign), facing(c, sign), facing(c, sign), facing(a, sign)], [[ua, 0], [uc, 0], [uc, 1], [ua, 1]])
    }
  }
  const walls = (b: Builder, front: number, back: number) => {
    const h = height / 2 + grow
    const list = steps(-half, half)
    for (const sign of [1, -1] as const) {
      const up: P = [0, sign, 0]
      for (let i = 1; i < list.length; i++)
        b.quad([at(list[i - 1], sign * h, front), at(list[i], sign * h, front), at(list[i], sign * h, back), at(list[i - 1], sign * h, back)], [up, up, up, up])
      const out: P = [sign, 0, 0]
      b.quad([at(sign * half, -h, front), at(sign * half, h, front), at(sign * half, h, back), at(sign * half, -h, back)], [out, out, out, out])
    }
    sheet(b, -half, half, -h, h, back, -1)
  }
  const active = {
    s0: -arc / 2 + spec.bezelMm.left, s1: arc / 2 - spec.bezelMm.right,
    y0: -height / 2 + spec.bezelMm.bottom, y1: height / 2 - spec.bezelMm.top,
  }
  return { half, h: height / 2 + grow, at, steps, sheet, walls, active }
}

/** Housing with a real-size bezel frame around an opening for the active area. */
export function bodyGeometry(spec: MonitorSpec) {
  const b = new Builder(), k = shape(spec), a = k.active
  k.sheet(b, -k.half, k.half, a.y1, k.h, 0, 1)
  k.sheet(b, -k.half, k.half, -k.h, a.y0, 0, 1)
  k.sheet(b, -k.half, a.s0, a.y0, a.y1, 0, 1)
  k.sheet(b, a.s1, k.half, a.y0, a.y1, 0, 1)
  k.walls(b, 0, -spec.bodyDepthMm)
  return b.build()
}

export function screenGeometry(spec: MonitorSpec) {
  const b = new Builder(), k = shape(spec), a = k.active
  k.sheet(b, a.s0, a.s1, a.y0, a.y1, 0, 1)
  return b.build()
}

/** The line between bezel and active area. */
export function screenEdgeGeometry(spec: MonitorSpec) {
  const k = shape(spec), a = k.active, s = k.steps(a.s0, a.s1)
  const loop = [...s.map((v) => k.at(v, a.y0, 0.6)), ...s.reverse().map((v) => k.at(v, a.y1, 0.6))]
  return new THREE.BufferGeometry().setFromPoints(loop.map((p) => new THREE.Vector3(...p)))
}

/** A slightly larger closed shell. Drawn inside out, it shows as an outline. */
export function outlineGeometry(spec: MonitorSpec, grow: number) {
  const b = new Builder(), k = shape(spec, grow)
  k.sheet(b, -k.half, k.half, -k.h, k.h, grow, 1)
  k.walls(b, grow, -spec.bodyDepthMm - grow)
  return b.build()
}
