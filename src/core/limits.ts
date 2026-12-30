import { TOPS } from './tops'
import type { Desk } from './types'

export const MAX_MONITORS = 8
export const DESK = { minWidth: 800, maxWidth: 3000, minDepth: 500, maxDepth: 1200, step: 10 } as const
export const DEFAULT_DESK: Desk = { width: 1600, depth: 750, top: TOPS[0].id }
export const MAX_X = 2000
export const MAX_Z = 600
export const MAX_TOP = 1800
export const MAX_ANGLE = 90
export const MOUNT_TILT = 30

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

// `+ 0` turns -0 into 0 so that values survive an encode/decode round trip.
export const round1 = (v: number) => Math.round(v * 10) / 10 + 0
export const ceil1 = (v: number) => Math.ceil(v * 10 - 1e-6) / 10 + 0
export const floor1 = (v: number) => Math.floor(v * 10 + 1e-6) / 10 + 0

export function clampDesk(desk: Desk): Desk {
  // Whole millimeters, so that a typed size is kept. The sliders themselves move in steps of `DESK.step`.
  const snap = (v: number, lo: number, hi: number) => clamp(Math.round(v), lo, hi)
  return {
    width: snap(desk.width, DESK.minWidth, DESK.maxWidth),
    depth: snap(desk.depth, DESK.minDepth, DESK.maxDepth),
    top: desk.top,
  }
}
