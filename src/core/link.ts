import { DEFAULT_CONTENT, isContentId } from './content'
import { clampDesk, MAX_MONITORS } from './limits'
import { clampMonitor } from './placement'
import { isTopId, TOPS } from './tops'
import type { Catalog, Layout, MonitorState, Orientation } from './types'

/**
 * Format 1: v1_<width>.<depth>[.<top>]_<monitor>_<monitor>…, where a missing top is the default one.
 * Monitor:  id.s|m.x.y.z.angle.tilt.orientation.content, with x, y and z in tenths of a millimeter.
 * Every character is URL-safe, and IDs can't contain "." or "_".
 */
const VERSION = 1
const MAX_INPUT = 20_000

const tenths = (v: number) => String(Math.round(v * 10))

export function encodeLayout(layout: Layout): string {
  const monitors = layout.monitors.map((m) =>
    [m.catalogId, m.mode === 'stand' ? 's' : 'm', tenths(m.x), tenths(m.y), tenths(m.z), m.angle, m.tilt, m.orientation, m.content].join('.'))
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

  const monitors: MonitorState[] = []
  let unknown = 0, extra = 0
  for (const item of items) {
    const p = /^([a-z0-9-]+)\.([sm])\.(-?\d{1,9})\.(-?\d{1,9})\.(-?\d{1,9})\.(-?\d{1,9})\.(-?\d{1,9})\.(-?\d{1,9})\.([a-z0-9-]+)$/.exec(item)
    if (!p) return failed
    const spec = catalog.get(p[1])
    if (!spec) { unknown++; continue }
    if (monitors.length >= MAX_MONITORS) { extra++; continue }
    const quarter = Math.min(3, Math.max(0, Math.round(Number(p[8]) / 90)))
    monitors.push(clampMonitor(spec, {
      uid: monitors.length + 1, catalogId: p[1], mode: p[2] === 's' ? 'stand' : 'mount',
      x: Number(p[3]) / 10, y: Number(p[4]) / 10, z: Number(p[5]) / 10, angle: Number(p[6]), tilt: Number(p[7]),
      orientation: (quarter * 90) as Orientation, content: isContentId(p[9]) ? p[9] : DEFAULT_CONTENT,
    }))
  }

  const layout = { desk: clampDesk({ width: Number(size[1]), depth: Number(size[2]), top: isTopId(size[3]) ? size[3] : TOPS[0].id }), monitors }
  const notes: string[] = []
  if (unknown) notes.push(`${unknown} ${unknown === 1 ? "monitor isn't" : "monitors aren't"} in the catalog and ${unknown === 1 ? 'was' : 'were'} skipped.`)
  if (extra) notes.push(`This link has more than ${MAX_MONITORS} monitors. Only the first ${MAX_MONITORS} were loaded.`)
  return { ok: true, layout, notes, changed: encodeLayout(layout) !== text }
}
