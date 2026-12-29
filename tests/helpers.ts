import { readFileSync } from 'node:fs'
import { loadCatalog } from '../src/core/catalog'
import { addMonitor, emptyLayout, replaceMonitor } from '../src/core/placement'
import type { Layout, MonitorState } from '../src/core/types'

export const rawCatalog = () => JSON.parse(readFileSync('public/catalog.json', 'utf8')) as Record<string, any>[]
export const { catalog } = loadCatalog(rawCatalog())
export const QHD = 'generic-27-qhd'
export const CHIN = 'generic-27-fhd-chin'

export const build = (...ids: string[]): Layout =>
  ids.reduce((l, id) => addMonitor(catalog, l, id).layout, emptyLayout())
export const patch = (l: Layout, uid: number, p: Partial<MonitorState>): Layout =>
  replaceMonitor(l, { ...l.monitors.find((m) => m.uid === uid)!, ...p })
export const get = (l: Layout, uid: number) => l.monitors.find((m) => m.uid === uid)!
export const near = (from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }) =>
  Math.hypot(from.x - to.x, from.y - to.y, from.z - to.z) / 4
