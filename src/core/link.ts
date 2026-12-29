import { DEFAULT_CONTENT, isContentId } from './content'
import { fitArm } from './arm'
import { clampDesk, MAX_MONITORS } from './limits'
import { clampMonitor } from './placement'
import { isTopId, TOPS } from './tops'
import type { Catalog, Layout, MonitorState, Orientation } from './types'

/**
 * Format 1: v1_<width>.<depth>[.<top>]_<monitor>_<monitor>…, where a missing top is the default one.
 * Monitor:  id.s|m.x.y.z.angle.tilt.orientation.content, with x, y and z in tenths of a millimeter.
 * An arm replaces s|m with a<length>x<clamp>, both in whole millimeters. When two monitors share a post, each adds
 * w<position of the other monitor in the link, from 1>.
 * Every character is URL-safe, and IDs can't contain "." or "_".
 */
const VERSION = 1
const MAX_INPUT = 20_000

const tenths = (v: number) => String(Math.round(v * 10))

export function encodeLayout(layout: Layout): string {
  const partner = (m: MonitorState) => {
    const at = m.arm?.with === undefined ? -1 : layout.monitors.findIndex((o) => o.uid === m.arm!.with)
    return at < 0 ? '' : `w${at + 1}`
  }
  const monitors = layout.monitors.map((m) =>
    [m.catalogId, m.arm ? `a${m.arm.length}x${m.arm.clampX}${partner(m)}` : m.mode === 'stand' ? 's' : 'm', tenths(m.x), tenths(m.y), tenths(m.z), m.angle, m.tilt, m.orientation, m.content].join('.'))
  const { width, depth, top } = layout.desk
  return [`v${VERSION}`, `${width}.${depth}${top === TOPS[0].id ? '' : `.${top}`}`, ...monitors].join('_')
}

export type DecodeResult =
  | { ok: true; layout: Layout; /** Messages for the user. */ notes: string[]; /** The link didn't load exactly as written. */ changed: boolean }
  | { ok: false; reason: string }

const FAILED = "This link couldn't be opened, so you're starting with an empty desk."

/** Reads a link as plain data. Never throws, whatever the input. */
export function decodeLayout(catalog: Catalog, hash: string): DecodeResult {
  const text = hash.replace(/^#/, '')
  const failed: DecodeResult = { ok: false, reason: FAILED }
  if (text.length > MAX_INPUT) return failed
  const [version, desk, ...items] = text.split('_')
  if (version !== `v${VERSION}`) return failed
  const size = /^(\d{1,9})\.(\d{1,9})(?:\.([a-z0-9-]+))?$/.exec(desk ?? '')
  if (!size) return failed

  const surface = clampDesk({ width: Number(size[1]), depth: Number(size[2]), top: isTopId(size[3]) ? size[3] : TOPS[0].id })
  const monitors: MonitorState[] = []
  /** Partners as written, by position in the link, and the monitors those positions became. */
  const wanted = new Map<number, number>(), loaded = new Map<number, number>()
  let unknown = 0, extra = 0
  for (const [i, item] of items.entries()) {
    const p = /^([a-z0-9-]+)\.([sm]|a\d{1,5}x-?\d{1,5}(?:w\d{1,3})?)\.(-?\d{1,9})\.(-?\d{1,9})\.(-?\d{1,9})\.(-?\d{1,9})\.(-?\d{1,9})\.(-?\d{1,9})\.([a-z0-9-]+)$/.exec(item)
    if (!p) return failed
    const spec = catalog.get(p[1])
    if (!spec) { unknown++; continue }
    if (monitors.length >= MAX_MONITORS) { extra++; continue }
    const quarter = Math.min(3, Math.max(0, Math.round(Number(p[8]) / 90)))
    const [length, clampX, partner] = p[2].length > 1 ? p[2].slice(1).split(/[xw]/).map(Number) : []
    if (partner !== undefined) wanted.set(i + 1, partner)
    loaded.set(i + 1, monitors.length)
    monitors.push(fitArm(spec, clampMonitor(spec, {
      ...(length !== undefined && { arm: { length, clampX } }),
      uid: monitors.length + 1, catalogId: p[1], mode: p[2] === 's' ? 'stand' : 'mount',
      x: Number(p[3]) / 10, y: Number(p[4]) / 10, z: Number(p[5]) / 10, angle: Number(p[6]), tilt: Number(p[7]),
      orientation: (quarter * 90) as Orientation, content: isContentId(p[9]) ? p[9] : DEFAULT_CONTENT,
    }), surface))
  }

  // Two monitors share a post only when each names the other and their clamps agree.
  for (const [at, to] of wanted) {
    const a = monitors[loaded.get(at)!], index = loaded.get(to), b = index === undefined ? undefined : monitors[index]
    if (at !== to && b && wanted.get(to) === at && a.arm!.clampX === b.arm!.clampX) monitors[loaded.get(at)!] = { ...a, arm: { ...a.arm!, with: b.uid } }
  }

  const layout = { desk: surface, monitors }
  const notes: string[] = []
  if (unknown) notes.push(`${unknown} ${unknown === 1 ? "monitor isn't" : "monitors aren't"} in the catalog and ${unknown === 1 ? 'was' : 'were'} skipped.`)
  if (extra) notes.push(`This link has more than ${MAX_MONITORS} monitors. Only the first ${MAX_MONITORS} were loaded.`)
  return { ok: true, layout, notes, changed: encodeLayout(layout) !== text }
}
