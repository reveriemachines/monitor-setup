import { rotate, type Pose } from './geometry'
import { ceil1, clamp, floor1, round1 } from './limits'
import type { ArmState, Desk, MonitorSpec, MonitorState, Vec3 } from './types'

/**
 * A generic desk arm: a clamp on the back edge of the desk, a post, and two level links that are each half the arm's
 * length. The post is as tall as the monitor needs. It isn't modeled on any product.
 */
export const ARM = { min: 300, max: 700, step: 10, start: 500 } as const
/** The clamp keeps this far from the desk's left and right edges. */
const CLAMP_MARGIN = 50
/** How far the post stands in from the back edge. */
const POST_INSET = 45
/** How much higher the upper link is than the lower one. */
export const LINK_STEP = 36
/** Heights of the joint at the end of the arm. The highest holds the 57-inch monitor in portrait at any tilt. */
const LOWEST = 80, HIGHEST = 800
/** Closest the end of the arm comes to the post. */
const NEAREST = 60
/** From the back of the body to the joint at the end of the arm: the mounting plate, then a short neck. */
export const PLATE_MM = 12
export const PLATE_WIDTH = 110
export const POST_RADIUS = 17
export const LINK = { width: 44, height: 26 } as const
export const CLAMP = { width: 90, height: 10, depth: 100, offset: -5 } as const
export const NECK_MM = 45
/** The clamp sits on whole millimeters, so a monitor this close to straight in front of the post counts as centered. */
const CENTERED = 1
/** Positions are stored to 0.1 mm, so a reach that is off by less than this still counts. */
const SLACK = 0.2

export type Keep = 'x' | 'z'

export const clampLimit = (desk: Desk) => Math.floor(desk.width / 2 - CLAMP_MARGIN)
const postAt = (arm: ArmState, desk: Desk) => ({ x: arm.clampX, z: -desk.depth / 2 + POST_INSET })

/** The joint at the end of the arm: its place, and its distance from the post along each axis. */
function endOf(spec: MonitorSpec, m: Pose, arm: ArmState, desk: Desk) {
  const o = rotate({ x: 0, y: 0, z: -(spec.bodyDepthMm + PLATE_MM + NECK_MM) }, m), p = postAt(arm, desk)
  const at: Vec3 = { x: m.x + o.x, y: m.y + o.y, z: m.z + o.z }
  return { at, x: at.x - p.x, z: at.z - p.z }
}

export function armReaches(spec: MonitorSpec, m: Pose, arm: ArmState, desk: Desk): boolean {
  const e = endOf(spec, m, arm, desk), d = Math.hypot(e.x, e.z)
  return d >= NEAREST - SLACK && d <= arm.length + SLACK && e.at.y >= LOWEST - SLACK && e.at.y <= HIGHEST + SLACK
}

/** Shortest arm that reaches the monitor where it is. It can be longer than any arm is allowed to be. */
export function shortestArm(spec: MonitorSpec, m: Pose, clampX: number, desk: Desk): number {
  const e = endOf(spec, m, { length: 0, clampX }, desk)
  return Math.max(ARM.min, Math.ceil((Math.hypot(e.x, e.z) - SLACK) / ARM.step) * ARM.step)
}

/** Where the clamp can go while the arm still holds the monitor where it is. */
export function clampRange(spec: MonitorSpec, m: Pose, arm: ArmState, desk: Desk) {
  const e = endOf(spec, m, arm, desk), limit = clampLimit(desk)
  const half = Math.sqrt(Math.max(0, arm.length ** 2 - e.z ** 2))
  return { min: Math.min(arm.clampX, Math.max(-limit, Math.ceil(e.at.x - half))), max: Math.max(arm.clampX, Math.min(limit, Math.floor(e.at.x + half))) }
}

/** Heights the arm can hold a monitor at. */
export function armHeights(spec: MonitorSpec, m: Pose, arm: ArmState, desk: Desk) {
  const up = endOf(spec, m, arm, desk).at.y - m.y
  return { min: ceil1(LOWEST - up), max: floor1(HIGHEST - up) }
}

/**
 * Brings a monitor back within reach of its arm. `keep` is the direction being changed: the other one stays as it is
 * when possible.
 */
export function fitArm(spec: MonitorSpec, m: MonitorState, desk: Desk, keep: Keep = 'x'): MonitorState {
  if (!m.arm) return m
  const limit = clampLimit(desk)
  const arm: ArmState = { ...m.arm, length: clamp(Math.round(m.arm.length), ARM.min, ARM.max), clampX: clamp(Math.round(m.arm.clampX), -limit, limit) + 0 }
  const next: MonitorState = arm.length === m.arm.length && arm.clampX === m.arm.clampX ? m : { ...m, arm }
  if (armReaches(spec, next, arm, desk)) return next

  const e = endOf(spec, next, arm, desk), d = Math.hypot(e.x, e.z), far = arm.length, h = armHeights(spec, next, arm, desk)
  let { x, z } = e
  if (d > far) {
    // Give way in the direction being changed. If the other direction is already too far, shorten both.
    if (keep === 'x' && Math.abs(z) < far) x = Math.sign(x) * Math.sqrt(far * far - z * z)
    else if (keep === 'z' && Math.abs(x) < far) z = Math.sign(z) * Math.sqrt(far * far - x * x)
    else { x *= far / d; z *= far / d }
  } else if (d < NEAREST) z = Math.sqrt(NEAREST * NEAREST - x * x) // Goes around the front of the post.
  return { ...next, x: round1(next.x + x - e.x), y: clamp(next.y, h.min, h.max), z: round1(next.z + z - e.z) }
}

/** Joints of the arm, for drawing. The post and elbow are at the height of the lower link. */
export function armPose(spec: MonitorSpec, m: MonitorState, desk: Desk) {
  const arm = m.arm!, link = arm.length / 2, p = postAt(arm, desk), e = endOf(spec, m, arm, desk)
  const y = e.at.y - LINK_STEP, d = Math.max(1, Math.hypot(e.x, e.z))
  const aside = Math.sqrt(Math.max(0, link * link - (d / 2) ** 2)) / d
  const facing = rotate({ x: 0, y: 0, z: 1 }, m)
  // The arm can fold to either side. The elbow goes to the side that is farther behind the screen,
  // or to the right when the post is straight behind it.
  const side = e.z * facing.x - e.x * facing.z > CENTERED ? -1 : 1
  const back = rotate({ x: 0, y: 0, z: -(spec.bodyDepthMm + PLATE_MM) }, m)
  return {
    post: { ...p, y },
    elbow: { x: p.x + e.x / 2 + side * e.z * aside, y, z: p.z + e.z / 2 - side * e.x * aside },
    end: e.at,
    plate: { x: m.x + back.x, y: m.y + back.y, z: m.z + back.z },
  }
}
