import type { Catalog, MonitorSpec, Side } from './types'

const SIZE_TOLERANCE_MM = 3
const SIDES: Side[] = ['top', 'right', 'bottom', 'left']

export interface CatalogProblem { id: string; reason: string }

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** Outer size calculated from the active area, bezels and curve (DATA-5, DATA-6). */
export function calculatedSize(s: Pick<MonitorSpec, 'activeWidthMm' | 'activeHeightMm' | 'bezelMm' | 'curveRadiusMm'>) {
  const arc = s.activeWidthMm + s.bezelMm.left + s.bezelMm.right
  const height = s.activeHeightMm + s.bezelMm.top + s.bezelMm.bottom
  const r = s.curveRadiusMm
  return {
    arc,
    height,
    width: r === null ? arc : 2 * r * Math.sin(arc / (2 * r)),
    /** How far the side edges sit in front of the middle of the curve. */
    sagitta: r === null ? 0 : r * (1 - Math.cos(arc / (2 * r))),
  }
}

/** Returns why an entry is invalid, or null when it is valid. */
export function entryProblem(e: unknown): string | null {
  if (!isObj(e)) return 'entry is not an object'
  const missing = (o: Obj, keys: string[], prefix = '') => {
    const k = keys.find((key) => o[key] === undefined)
    return k ? `missing field ${prefix}${k}` : null
  }
  const badSize = (o: Obj, keys: string[], prefix = '') => {
    for (const k of keys) {
      if (!isNum(o[k])) return `${prefix}${k} is not a number`
      if ((o[k] as number) <= 0) return `${prefix}${k} must be greater than zero`
    }
    return null
  }

  const gap = missing(e, ['id', 'name', 'placeholder', 'diagonalIn', 'resolution', 'activeWidthMm', 'activeHeightMm',
    'curveRadiusMm', 'bezelMm', 'outerWidthMm', 'outerHeightMm', 'bodyDepthMm', 'bodyColor', 'stand'])
  if (gap) return gap
  if (typeof e.id !== 'string' || !/^[a-z0-9-]+$/.test(e.id)) return 'id must use only lowercase letters, digits and hyphens'
  if (typeof e.name !== 'string' || !e.name) return 'name must be text'
  if (e.brand !== undefined && (typeof e.brand !== 'string' || !e.brand)) return 'brand must be text'
  if (typeof e.placeholder !== 'boolean') return 'placeholder must be true or false'
  if (e.estimated !== undefined && !(Array.isArray(e.estimated) && e.estimated.every((t) => typeof t === 'string' && t)))
    return 'estimated must be a list of text'
  if (!e.placeholder && e.vesa === undefined) return 'missing field vesa: a real monitor needs its VESA pattern and the maker page that states it'
  if (e.vesa !== undefined) {
    const v = e.vesa
    if (!isObj(v)) return 'vesa must be an object'
    if (!Array.isArray(v.patternsMm) || !v.patternsMm.every((p) => Array.isArray(p) && p.length === 2 && p.every((n) => isNum(n) && n > 0)))
      return 'vesa.patternsMm must be a list of width and height pairs'
    if (typeof v.source !== 'string' || !/^https:\/\/\S+$/.test(v.source)) return "vesa.source must be a link to the maker's page"
    if (v.note !== undefined && (typeof v.note !== 'string' || !v.note)) return 'vesa.note must be text'
    if (!v.patternsMm.length && !v.note) return 'vesa.note must say why no pattern is confirmed'
  }
  if (!e.placeholder && e.weight === undefined) return "missing field weight: a real monitor needs its maker's weight and the page that states it"
  if (e.weight !== undefined) {
    const w = e.weight
    if (!isObj(w)) return 'weight must be an object'
    for (const k of ['withoutStandKg', 'withStandKg']) if (w[k] !== null && !(isNum(w[k]) && (w[k] as number) > 0)) return `weight.${k} must be a number above zero, or null`
    if (w.withoutStandKg !== null && w.withStandKg !== null && (w.withoutStandKg as number) > (w.withStandKg as number)) return 'weight is more without the stand than with it'
    if (typeof w.source !== 'string' || !/^https:\/\/\S+$/.test(w.source)) return "weight.source must be a link to the maker's page"
    if (w.note !== undefined && (typeof w.note !== 'string' || !w.note)) return 'weight.note must be text'
    if (w.withoutStandKg === null && w.withStandKg === null && !w.note) return 'weight.note must say why there is no weight'
  }
  if (typeof e.bodyColor !== 'string' || !/^#[0-9a-f]{6}$/i.test(e.bodyColor)) return 'bodyColor must look like #1b1b1d'
  if (!Array.isArray(e.resolution) || e.resolution.length !== 2 || !e.resolution.every((n) => Number.isInteger(n) && n > 0))
    return 'resolution must be two positive whole numbers'
  const size = badSize(e, ['diagonalIn', 'activeWidthMm', 'activeHeightMm', 'outerWidthMm', 'outerHeightMm', 'bodyDepthMm'])
  if (size) return size
  if (!isObj(e.bezelMm)) return 'bezelMm must be an object'
  const bezel = missing(e.bezelMm, SIDES, 'bezelMm.') ?? badSize(e.bezelMm, SIDES, 'bezelMm.')
  if (bezel) return bezel
  if (e.curveRadiusMm !== null) {
    const curve = badSize(e, ['curveRadiusMm'])
    if (curve) return curve
  }

  const s = e as unknown as MonitorSpec
  const calc = calculatedSize(s)
  if (s.curveRadiusMm !== null && calc.arc >= Math.PI * s.curveRadiusMm) return 'curveRadiusMm is too small for the width'
  const dw = Math.abs(s.outerWidthMm - calc.width)
  const dh = Math.abs(s.outerHeightMm - calc.height)
  if (dw > SIZE_TOLERANCE_MM) return `outerWidthMm is ${s.outerWidthMm} but the calculated width is ${calc.width.toFixed(1)}`
  if (dh > SIZE_TOLERANCE_MM) return `outerHeightMm is ${s.outerHeightMm} but the calculated height is ${calc.height.toFixed(1)}`

  if (e.back !== undefined) {
    if (!isObj(e.back)) return 'back must be an object'
    const back = badSize(e.back, ['edgeMm', ...['sideRiseMm', 'topRiseMm', 'bottomRiseMm'].filter((k) => (e.back as Obj)[k] !== undefined)], 'back.')
    if (back) return back
    if ((e.back.edgeMm as number) > s.bodyDepthMm) return 'back.edgeMm is more than bodyDepthMm'
    if (e.back.color !== undefined && !/^#[0-9a-f]{6}$/i.test(String(e.back.color))) return 'back.color must look like #1b1b1d'
    if (e.back.hub !== undefined) {
      if (!isObj(e.back.hub)) return 'back.hub must be an object'
      const hub = badSize(e.back.hub, ['diameterMm', 'tipDiameterMm', 'fromMm'], 'back.hub.')
      if (hub) return hub
      if ((e.back.hub.fromMm as number) > s.bodyDepthMm || (e.back.hub.fromMm as number) < (e.back.edgeMm as number)) return 'back.hub.fromMm must be between edgeMm and bodyDepthMm'
    }
  }

  if (e.stand !== null) {
    if (!isObj(e.stand)) return 'stand must be an object or null'
    const st = e.stand
    const stand = missing(st, ['minTopMm', 'maxTopMm', 'baseWidthMm', 'baseDepthMm', 'baseOffsetMm', 'canPivot', 'tiltMinDeg', 'tiltMaxDeg'], 'stand.')
      ?? badSize(st, ['minTopMm', 'maxTopMm', 'baseWidthMm', 'baseDepthMm'], 'stand.')
    if (stand) return stand
    if (st.basePlan !== undefined && !(Array.isArray(st.basePlan) && st.basePlan.length >= 3
      && st.basePlan.every((p) => Array.isArray(p) && p.length === 2 && p.every((v) => isNum(v) && Math.abs(v) <= 0.5))))
      return 'stand.basePlan must be at least 3 points between -0.5 and 0.5'
    if (st.baseBandMm !== undefined) {
      if (st.basePlan === undefined) return 'stand.baseBandMm needs stand.basePlan'
      const band = badSize(st, ['baseBandMm'], 'stand.')
      if (band) return band
    }
    if (st.column !== undefined) {
      if (!isObj(st.column)) return 'stand.column must be an object'
      const column = badSize(st.column, ['widthMm', 'depthMm', 'minHeightMm', 'maxHeightMm', 'topBehindMm', 'footBehindMm', 'armWidthMm', 'armHeightMm',
        ...(st.column.jointMm === undefined ? [] : ['jointMm'])], 'stand.column.')
      if (column) return column
      if (!isNum(st.column.armYMm)) return 'stand.column.armYMm is not a number'
    }
    if (!isNum(st.baseOffsetMm)) return 'stand.baseOffsetMm is not a number'
    if (typeof st.canPivot !== 'boolean') return 'stand.canPivot must be true or false'
    if (!Number.isInteger(st.tiltMinDeg) || !Number.isInteger(st.tiltMaxDeg)) return 'stand tilt limits must be whole degrees'
    if ((st.tiltMinDeg as number) > 0 || (st.tiltMaxDeg as number) < 0) return 'stand tilt limits must include 0'
    if ((st.minTopMm as number) > (st.maxTopMm as number)) return 'stand.minTopMm is greater than stand.maxTopMm'
    if ((st.maxTopMm as number) < calc.height) return 'stand is too low to hold the body above the desk'
  }
  return null
}

/** Keeps valid entries and lists the ones left out, with reasons (DATA-3). */
export function loadCatalog(raw: unknown): { catalog: Catalog; problems: CatalogProblem[] } {
  if (!Array.isArray(raw)) throw new Error('The catalog is not a list')
  const catalog = new Map<string, MonitorSpec>()
  const problems: CatalogProblem[] = []
  raw.forEach((entry: unknown, i) => {
    const id = isObj(entry) && typeof entry.id === 'string' ? entry.id : `entry ${i + 1}`
    const reason = entryProblem(entry) ?? (catalog.has(id) ? 'id is already used by an earlier entry' : null)
    if (reason) problems.push({ id, reason })
    else catalog.set(id, entry as MonitorSpec)
  })
  return { catalog, problems }
}

/** Lower and upper limits, both included. Null means no limit. */
export type Range = readonly [number | null, number | null]
export interface CatalogFilter { brand?: string; diagonalIn?: Range; widthMm?: Range; heightMm?: Range }

/** The mounting pattern in words, or null for placeholders. */
export const vesaText = ({ vesa }: MonitorSpec) => (vesa ? vesa.patternsMm.map(([w, h]) => `${w} × ${h}`).join(' or ') + (vesa.patternsMm.length ? ' mm' : 'not confirmed') : null)

export const brandOf = (s: MonitorSpec) => s.brand ?? 'Other'
export const brands = (catalog: Catalog) => [...new Set([...catalog.values()].map(brandOf))].sort((a, b) => a.localeCompare(b))

const within = (v: number, [min, max]: Range = [null, null], slack = 0) => (min === null || v >= min - slack) && (max === null || v <= max + slack)
/** Shops round diagonals, so a 26.5-inch screen also counts as 27. */
const diagonalFits = (d: number, [min, max]: Range = [null, null]) => within(Math.max(d, Math.round(d)), [min, null]) && within(Math.min(d, Math.round(d)), [null, max])
/** Sizes are shown to 0.1 inch, so a typed size matches anything that shows as that size. */
const SHOWN_MM = 1.27 + 1e-6

export function searchCatalog(catalog: Catalog, query: string, filter: CatalogFilter = {}): MonitorSpec[] {
  const words = query.toLowerCase().replace(/[×*]/g, 'x').split(/\s+/).filter(Boolean)
  return [...catalog.values()]
    .filter((s) => {
      if (filter.brand && brandOf(s) !== filter.brand) return false
      if (!diagonalFits(s.diagonalIn, filter.diagonalIn) || !within(s.activeWidthMm, filter.widthMm, SHOWN_MM) || !within(s.activeHeightMm, filter.heightMm, SHOWN_MM)) return false
      const text = `${brandOf(s)} ${s.name} ${s.diagonalIn}" ${s.diagonalIn}in ${s.diagonalIn}-inch ${s.resolution.join('x')} ${s.resolution.join(' x ')} ${s.curveRadiusMm ? 'curved' : 'flat'} ${s.vesa?.patternsMm.map(([w, h]) => `vesa ${w}x${h} ${w} x ${h}`).join(' ') ?? ''}`.toLowerCase()
      return words.every((w) => text.includes(w))
    })
    .sort((a, b) => a.diagonalIn - b.diagonalIn || a.name.localeCompare(b.name))
}
