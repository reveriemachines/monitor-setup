import { describe, expect, it } from 'vitest'
import { loadCatalog, searchCatalog } from '../src/core/catalog'
import { bodyBounds, sideEdge, specOf, toWorld } from '../src/core/geometry'
import { defaultUnit, findGaps, formatLength } from '../src/core/measure'
import { findOverlaps } from '../src/core/overlap'
import { addMonitor, duplicateMonitor, moveMonitor, rotateMonitor, setAngle, setDesk, setMode, setTilt } from '../src/core/placement'
import { snapMonitor } from '../src/core/snapping'
import { build, catalog, CHIN, get, near, patch, QHD, rawCatalog } from './helpers'

describe('catalog', () => {
  it('rejects missing fields, bad sizes, bad ids and duplicates', () => {
    const cases: [string, (e: any) => void][] = [
      ['missing field stand', (e) => delete e.stand],
      ['missing field bezelMm.top', (e) => delete e.bezelMm.top],
      ['bodyDepthMm', (e) => (e.bodyDepthMm = 0)],
      ['activeWidthMm', (e) => (e.activeWidthMm = -5)],
      ['id must', (e) => (e.id = 'Not Valid')],
      ['already used', (e) => (e.id = 'generic-24-wuxga')],
    ]
    for (const [reason, edit] of cases) {
      const raw = rawCatalog()
      edit(raw[4])
      const r = loadCatalog(raw)
      expect(r.catalog.size).toBe(9)
      expect(r.problems[0].reason).toContain(reason)
    }
    expect(loadCatalog([null, 3, 'x']).problems).toHaveLength(3)
  })
  it('searches name, size and resolution, sorted by diagonal', () => {
    expect(searchCatalog(catalog, '').map((s) => s.diagonalIn)).toEqual([23.8, 24.1, 27, 27, 27, 27.6, 31.5, 34, 37.5, 49])
    expect(searchCatalog(catalog, '3840x2160')).toHaveLength(2)
    expect(searchCatalog(catalog, '31.5')[0].id).toBe('generic-32-4k')
    expect(searchCatalog(catalog, 'ULTRAWIDE')).toHaveLength(3)
  })
})

describe('coordinates', () => {
  const at = (p: object) => ({ x: 0, y: 0, z: 0, angle: 0, tilt: 0, orientation: 0 as const, ...p })
  it('follows the direction conventions', () => {
    expect(toWorld({ x: 0, y: 0, z: 1 }, at({ angle: 90 })).x).toBeCloseTo(1) // faces the viewer's right
    expect(toWorld({ x: 0, y: 0, z: 1 }, at({ tilt: 30 })).y).toBeGreaterThan(0) // faces upward
    expect(toWorld({ x: 0, y: -1, z: 0 }, at({ orientation: 90 })).x).toBeCloseTo(-1) // chin on the left
  })
  it('brings curved side edges toward the viewer', () => {
    const spec = catalog.get('generic-49-dqhd-curved')!
    expect(sideEdge(spec, at({}), 'left').z).toBeCloseTo(179.8, 1)
  })
})

describe('placement', () => {
  it('starts centered, 240 mm from the back edge, halfway up the stand', () => {
    expect(get(build(QHD), 1)).toMatchObject({ x: 0, z: -135, y: 282.4, mode: 'stand', angle: 0 })
  })
  it('uses the left side once the right is full, then the limit', () => {
    const l = build(...Array(8).fill(QHD))
    const xs = l.monitors.map((m) => m.x)
    expect(xs.slice(0, 4)).toEqual([0, 611.7, 1223.4, 1835.1])
    expect(xs[4]).toBe(-611.7)
    expect(xs[7]).toBe(2000)
    expect(findOverlaps(catalog, l).length).toBeGreaterThan(0)
    expect(addMonitor(catalog, l, QHD).message).toMatch(/up to 8/)
  })
  it('resizing the desk never moves a monitor', () => {
    const l = build(QHD, CHIN)
    expect(setDesk(l, { width: 803, depth: 9999 })).toEqual({ desk: { width: 800, depth: 1000 }, monitors: l.monitors })
  })
  it('duplicates every setting', () => {
    const l = patch(build(QHD), 1, { tilt: 7, angle: 12, content: 'code', orientation: 90, y: 340 })
    const d = duplicateMonitor(catalog, l, 1)
    expect(get(d.layout, d.uid!)).toMatchObject({ tilt: 7, angle: 12, content: 'code', orientation: 90, y: 340 })
    expect(findGaps(catalog, d.layout)[0].body).toBeLessThan(0.1)
  })
  it('keeps position when mounted, and fits the stand when put back', () => {
    let l = build(QHD)
    const mounted = setMode(catalog, l, 1, 'mount')
    expect(mounted.layout.monitors[0]).toEqual({ ...l.monitors[0], mode: 'mount' })
    expect(mounted.message).toBeUndefined()
    l = patch(mounted.layout, 1, { y: 900, tilt: 30, orientation: 180 })
    const back = setMode(catalog, l, 1, 'stand')
    expect(back.layout.monitors[0]).toMatchObject({ y: 357.4, tilt: 21, orientation: 0 })
    expect(back.message).toBe("Changed height, tilt and orientation to fit the stand's range.")
  })
  it('turns a stand around its base and a mount around its face', () => {
    const l = build(QHD)
    const t = get(setAngle(catalog, l, 1, 90), 1)
    expect([t.x, t.z]).toEqual([40, -175])
    const m = get(setAngle(catalog, setMode(catalog, l, 1, 'mount').layout, 1, 90), 1)
    expect([m.x, m.z]).toEqual([0, -135])
  })
  it('stops a turn at the position limit without breaking the pivot', () => {
    let l = build(QHD, QHD)
    l = moveMonitor(catalog, moveMonitor(catalog, l, 1, { x: 1388.3, z: 500 }), 2, { x: 2000, z: 500 })
    l = setAngle(catalog, l, 2, -90)
    expect(get(l, 2).z).toBeLessThanOrEqual(600)
    expect(get(l, 2).angle).toBeLessThan(0)
    expect(findGaps(catalog, l)[0].body).toBeLessThan(0.1)
  })
  it('refuses to rotate when the stand is too low', () => {
    const raw = rawCatalog()
    raw[2].stand.maxTopMm = 400
    const low = loadCatalog(raw).catalog
    const l = addMonitor(low, build(), QHD).layout
    const r = rotateMonitor(low, l, 1)
    expect(r.layout).toBe(l)
    expect(r.message).toMatch(/high enough/)
  })
  it('keeps tilted bodies off the desk', () => {
    let l = moveMonitor(catalog, setMode(catalog, build(QHD), 1, 'mount').layout, 1, { y: 0 })
    l = setTilt(catalog, l, 1, -30)
    expect(bodyBounds(specOf(catalog, get(l, 1)), get(l, 1)).minY).toBeGreaterThanOrEqual(-0.001)
  })
  it('T18 sideways and vertical moves never change depth', () => {
    const l = moveMonitor(catalog, build(QHD), 1, { x: 300, y: 330 })
    expect(get(l, 1).z).toBe(-135)
  })
})

describe('snapping', () => {
  it('needs both 40 mm and 10 pixels', () => {
    const l = moveMonitor(catalog, build(QHD), 1, { x: 30 })
    expect(get(snapMonitor(catalog, l, 1, { x: true, y: false }, () => 5).layout, 1).x).toBe(0)
    expect(snapMonitor(catalog, l, 1, { x: true, y: false }, () => 11).layout).toBe(l)
    const far = moveMonitor(catalog, l, 1, { x: 41 })
    expect(snapMonitor(catalog, far, 1, { x: true, y: false }, () => 0).layout).toBe(far)
  })
  it('joins edges at different angles', () => {
    let l = setAngle(catalog, build(QHD, QHD), 2, -30)
    l = moveMonitor(catalog, l, 2, { x: get(l, 2).x + 15, z: get(l, 2).z + 10 })
    l = snapMonitor(catalog, l, 2, { x: true, y: false }, near).layout
    expect(findGaps(catalog, l)[0].body).toBeLessThan(0.1)
  })
  it('lines up screens whatever their bezels, within the stand range', () => {
    let l = build(CHIN, QHD)
    // Tops line up at y 268.9 + 168.1 + 6 - 168.1 - 2.5
    l = moveMonitor(catalog, l, 2, { y: 270 })
    const s = snapMonitor(catalog, l, 2, { x: false, y: true }, near)
    expect(s.guides[0].label).toMatch(/^Screen/)
  })
  it('joins curved monitors without overlap', () => {
    const l = build('generic-49-dqhd-curved', 'generic-34-uwqhd-curved', QHD)
    expect(findOverlaps(catalog, l)).toEqual([])
    findGaps(catalog, l).forEach((g) => expect(g.body).toBeLessThan(0.1))
  })
})

describe('measurements', () => {
  it('skips pairs with a monitor between them', () => {
    let l = build(QHD, QHD, QHD)
    for (const uid of [1, 2, 3]) l = rotateMonitor(catalog, l, uid).layout
    l = moveMonitor(catalog, l, 2, { x: 355.2 })
    l = moveMonitor(catalog, l, 3, { x: 710.4 })
    expect(findGaps(catalog, l).map((g) => [g.a, g.b])).toEqual([[1, 2], [2, 3]])
  })
  it('formats units', () => {
    expect(formatLength(1223.4, 'cm')).toBe('122.3 cm')
    expect(formatLength(1223.4, 'in')).toBe('48.2 in')
    expect(defaultUnit('en-US')).toBe('in')
    expect(defaultUnit('en-GB')).toBe('cm')
    expect(defaultUnit(undefined)).toBe('cm')
  })
})
