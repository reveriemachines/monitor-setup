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
  if (typeof e.placeholder !== 'boolean') return 'placeholder must be true or false'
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

  if (e.stand !== null) {
    if (!isObj(e.stand)) return 'stand must be an object or null'
    const st = e.stand
    const stand = missing(st, ['minTopMm', 'maxTopMm', 'baseWidthMm', 'baseDepthMm', 'baseOffsetMm', 'canPivot', 'tiltMinDeg', 'tiltMaxDeg'], 'stand.')
      ?? badSize(st, ['minTopMm', 'maxTopMm', 'baseWidthMm', 'baseDepthMm'], 'stand.')
    if (stand) return stand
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

export function searchCatalog(catalog: Catalog, query: string): MonitorSpec[] {
  const words = query.toLowerCase().replace(/[×*]/g, 'x').split(/\s+/).filter(Boolean)
  return [...catalog.values()]
    .filter((s) => {
      const text = `${s.name} ${s.diagonalIn}" ${s.diagonalIn}in ${s.diagonalIn}-inch ${s.resolution.join('x')} ${s.resolution.join(' x ')} ${s.curveRadiusMm ? 'curved' : 'flat'}`.toLowerCase()
      return words.every((w) => text.includes(w))
    })
    .sort((a, b) => a.diagonalIn - b.diagonalIn || a.name.localeCompare(b.name))
}
