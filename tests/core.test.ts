import { describe, expect, it } from 'vitest'
import { brands, calculatedSize, loadCatalog, searchCatalog, vesaText, type CatalogFilter } from '../src/core/catalog'
import { bodyBounds, sideEdge, specOf, toWorld } from '../src/core/geometry'
import { backDepth, backShape, basePieces, bodySolids, standColumn } from '../src/core/shape'
import { decodeLayout, encodeLayout } from '../src/core/link'
import { defaultUnit, findGaps, formatLength, parseEntry, weightText } from '../src/core/measure'
import { findOverlaps } from '../src/core/overlap'
import { ARM, armPose, armReaches } from '../src/core/arm'
import { addMonitor, deleteMonitor, duplicateMonitor, moveMonitor, rotateMonitor, setAngle, setArm, setDesk, setMode, setTilt, shareArm } from '../src/core/placement'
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
      ['brand must', (e) => (e.brand = 3)],
      ['estimated must', (e) => (e.estimated = 'chin')],
      ['back.edgeMm', (e) => (e.back = { edgeMm: 500 })],
      ['basePlan', (e) => (e.stand.basePlan = [[0, 2], [1, 1], [0, 0]])],
      ['baseBandMm needs', (e) => (e.stand.baseBandMm = 30)],
      ['already used', (e) => (e.id = 'generic-24-wuxga')],
    ]
    for (const [reason, edit] of cases) {
      const raw = rawCatalog()
      edit(raw[4])
      const r = loadCatalog(raw)
      expect(r.catalog.size).toBe(raw.length - 1)
      expect(r.problems[0].reason).toContain(reason)
    }
    expect(loadCatalog([null, 3, 'x']).problems).toHaveLength(3)
  })
  it('requires every real monitor to have a VESA pattern and weight stated by its maker', () => {
    // A new brand needs its own site added here. Shops and review sites never belong in this list.
    const makerSites: Record<string, string[]> = {
      Dell: ['dell.com'], Apple: ['apple.com'], LG: ['lg.com'], Samsung: ['samsung.com'], ASUS: ['asus.com'], BenQ: ['benq.com'],
      Gigabyte: ['gigabyte.com'], MSI: ['msi.com'], AOC: ['aoc.com'], ViewSonic: ['viewsonic.com'], Lenovo: ['lenovo.com'],
      EIZO: ['eizoglobal.com', 'eizo.de'], HP: ['hp.com'], Philips: ['philips.com'],
    }
    // In the catalog before the rule. Never add to this list: leave the monitor out instead.
    const unconfirmed = ['samsung-smart-m8-m80b', 'hp-z24f-g3']
    for (const e of rawCatalog().filter((m) => !m.placeholder)) {
      const host = new URL(e.vesa.source).hostname
      expect((makerSites[e.brand] ?? []).some((s) => host === s || host.endsWith(`.${s}`)), `${e.id}: ${host} is not the maker's site`).toBe(true)
      expect(e.vesa.patternsMm.length > 0, e.id).toBe(!unconfirmed.includes(e.id))
      const scale = new URL(e.weight.source).hostname
      expect((makerSites[e.brand] ?? []).some((s) => scale === s || scale.endsWith(`.${s}`)), `${e.id}: ${scale} is not the maker's site`).toBe(true)
      expect(e.weight.withoutStandKg !== null || e.weight.withStandKg !== null, e.id).toBe(e.id !== 'hp-z24f-g3')
    }
    const cases: [string, (e: any) => void][] = [
      ['missing field vesa', (e) => delete e.vesa],
      ['vesa.patternsMm', (e) => (e.vesa.patternsMm = '100x100')],
      ['vesa.source', (e) => delete e.vesa.source],
      ['missing field weight', (e) => delete e.weight],
      ['weight.withStandKg', (e) => (e.weight.withStandKg = 0)],
      ['weight is more', (e) => (e.weight.withoutStandKg = 50)],
      ['weight.source', (e) => (e.weight.source = 'dell.com')],
      ['weight.note', (e) => (e.weight = { withoutStandKg: null, withStandKg: null, source: e.weight.source })],
      ['vesa.note', (e) => (e.vesa = { patternsMm: [], source: e.vesa.source })],
    ]
    for (const [reason, edit] of cases) {
      const real = rawCatalog().find((m) => m.id === 'dell-u2723qe')!
      edit(real)
      expect(loadCatalog([real]).problems[0]?.reason).toContain(reason)
    }
    expect(weightText(catalog.get('asus-pa278qv')!, 'cm')).toBe('4.8 kg without stand, 7.6 kg with stand')
    expect(weightText(catalog.get('viewsonic-vp2756-4k')!, 'in')).toBe('16.6 lb with stand')
    expect(weightText(catalog.get(QHD)!, 'cm')).toBeNull()
    expect(vesaText(catalog.get('msi-mag-274qrf-qd-e2')!)).toBe('75 × 75 mm')
    expect(vesaText(catalog.get('lenovo-thinkvision-p49w-30')!)).toBe('100 × 100 or 200 × 100 mm')
    expect(vesaText(catalog.get('samsung-smart-m8-m80b')!)).toBe('not confirmed')
    expect(searchCatalog(catalog, 'vesa 75x75').map((s) => s.id)).toEqual(['msi-mag-274qrf-qd-e2', 'msi-mag-274upf'])
  })
  it('searches name, size and resolution, sorted by diagonal', () => {
    const starter = loadCatalog(rawCatalog().filter((e) => e.placeholder)).catalog
    expect(searchCatalog(starter, '').map((s) => s.diagonalIn)).toEqual([23.8, 24.1, 27, 27, 27, 27.6, 31.5, 34, 37.5, 49])
    expect(searchCatalog(starter, '3840x2160')).toHaveLength(2)
    expect(searchCatalog(starter, '31.5')[0].id).toBe('generic-32-4k')
    expect(searchCatalog(starter, 'ULTRAWIDE')).toHaveLength(3)
    expect(searchCatalog(catalog, 'dell 3840x2160').map((s) => s.id)).toEqual(['dell-aw2725q', 'dell-p2723qe', 'dell-u2723qe', 'dell-u2725qe', 'dell-u3223qe', 'dell-u3225qe', 'dell-aw3225qf'])
  })
  it('filters by brand, diagonal, screen width and screen height', () => {
    const ids = (f: CatalogFilter, q = '') => searchCatalog(catalog, q, f).map((s) => s.id)
    expect(brands(catalog)).toContain('BenQ')
    for (const s of searchCatalog(catalog, '', { brand: 'LG' })) expect(s.brand).toBe('LG')
    // 26.5, 26.7 and 27 inch screens are all sold as 27, but 27.6 is a 28.
    const d = searchCatalog(catalog, '', { diagonalIn: [27, 27] }).map((s) => s.diagonalIn)
    expect(new Set(d)).toEqual(new Set([26.5, 26.7, 27]))
    expect(ids({ diagonalIn: [31.5, 31.5] })).toContain('benq-pd3220u')
    for (const s of searchCatalog(catalog, '', { widthMm: [600, 800], heightMm: [null, 340] })) {
      expect(s.activeWidthMm).toBeGreaterThan(598)
      expect(s.activeWidthMm).toBeLessThan(802)
      expect(s.activeHeightMm).toBeLessThan(342)
    }
    expect(ids({ brand: 'Samsung', widthMm: [1000, null] })).toEqual(['samsung-odyssey-g9-g95c', 'samsung-odyssey-neo-g9-g95nc'])
    expect(ids({ brand: 'Dell', diagonalIn: [34, null] }, 'oled')).toEqual([])
    expect(ids({ brand: 'Dell', diagonalIn: [34, null] }, 'aw')).toEqual(['dell-aw3423dwf', 'dell-aw3425dw'])
    expect(ids({ diagonalIn: [40, 30] })).toEqual([])
    const { brand: _, ...plain } = rawCatalog()[0]
    expect(brands(loadCatalog([plain]).catalog)).toEqual(['Other'])
  })
  it('has a brand on every monitor', () => {
    for (const s of catalog.values()) expect(s.brand, s.id).toBeTruthy()
  })
})

describe('body shape', () => {
  it('is thin at the edges and reaches the published depth in the middle', () => {
    for (const spec of catalog.values()) {
      const k = backShape(spec), { arc, height } = calculatedSize(spec)
      expect(backDepth(spec, arc / 2, 0), spec.id).toBeCloseTo(k.edge)
      expect(backDepth(spec, 0, height / 2), spec.id).toBeCloseTo(k.edge)
      expect(backDepth(spec, 0, 0), spec.id).toBeCloseTo(k.depth)
      const deepest = Math.max(...bodySolids(spec).flatMap((s) => s.points.map((p) => -p.z)))
      expect(deepest, spec.id).toBeCloseTo(spec.bodyDepthMm, 0)
    }
  })
  it('keeps the stand column under the monitor at every height', () => {
    for (const spec of catalog.values()) {
      if (!spec.stand) continue
      const half = calculatedSize(spec).height / 2
      for (const top of [spec.stand.minTopMm, spec.stand.maxTopMm]) {
        const c = standColumn(spec, { y: top - half })
        expect(c.height, spec.id).toBeGreaterThan(0)
        expect(c.height, spec.id).toBeLessThanOrEqual(top)
        if (c.arm) expect(c.arm.from.y, spec.id).toBeLessThanOrEqual(c.height)
      }
    }
  })
})

describe('strip-shaped base', () => {
  it('stays inside its published size and leaves the open middle free', () => {
    const spec = catalog.get('lg-34wp85cn')!, s = spec.stand!
    const pieces = basePieces(spec)
    expect(pieces).toHaveLength(s.basePlan!.length - 1)
    for (const p of pieces.flat()) {
      expect(Math.abs(p.x)).toBeLessThanOrEqual(s.baseWidthMm / 2 + 0.01)
      expect(Math.abs(p.z)).toBeLessThanOrEqual(s.baseDepthMm / 2 + 0.01)
    }
    // Nothing covers the front middle, where a full plate would.
    const inside = (piece: { x: number; z: number }[], x: number, z: number) => {
      const signs = piece.map((a, i) => { const b = piece[(i + 1) % piece.length]; return (b.x - a.x) * (z - a.z) - (b.z - a.z) * (x - a.x) })
      return signs.every((v) => v > 0) || signs.every((v) => v < 0)
    }
    expect(pieces.some((p) => inside(p, 0, s.baseDepthMm / 4))).toBe(false)
    expect(pieces.some((p) => inside(p, 5, -s.baseDepthMm / 2 + s.baseBandMm! / 2))).toBe(true)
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
    expect(setDesk(catalog, l, { width: 803.4, depth: 9999 })).toEqual({ desk: { width: 803, depth: 1200, top: 'oak' }, monitors: l.monitors })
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
  it('stacks angled screens in the same plane after aligning centers', () => {
    for (const angle of [-45, 45]) {
      let l = patch(build(QHD, QHD), 1, { mode: 'mount', angle, y: 300, z: 0 })
      l = patch(l, 2, { mode: 'mount', angle, x: 8, y: 655, z: angle > 0 ? -8 : 8 })
      const r = snapMonitor(catalog, l, 2, { x: true, y: true }, near)
      expect(r.guides.map(g => g.label)).toEqual(['Centers aligned', 'Stacked on top'])
      expect(get(r.layout, 2)).toMatchObject({ x: 0, y: 655.2, z: 0 })
    }
  })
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

describe('typed values', () => {
  it('reads numbers, units and directions', () => {
    const cases: [string, 'in' | 'cm' | '°', number | null][] = [
      ['12.5', 'in', 317.5], [' 12,5 ', 'cm', 125], ['30 cm', 'in', 300], ['10"', 'cm', 254], ['-7', 'in', -177.8], ['7 in back', 'in', -177.8],
      ['+3', 'cm', 30], ['15 left', '°', -15], ['15° right', '°', 15], ['.5', 'cm', 5], ['0', 'cm', 0],
      ['', 'in', null], ['abc', 'in', null], ['1.2.3', 'in', null], ['5 cm', '°', null], ['5°', 'cm', null], ['1e3', 'cm', null],
    ]
    for (const [text, unit, mm] of cases) {
      const got = parseEntry(text, unit)
      if (mm === null) expect(got, text).toBeNull()
      else expect(got, text).toBeCloseTo(mm, 6)
    }
  })
})

describe('desk top', () => {
  it('goes into links only when it is not the default', () => {
    const oak = build(QHD), marble = setDesk(catalog, oak, { top: 'marble' })
    expect(encodeLayout(oak)).toMatch(/^v1_1600\.750_/)
    expect(encodeLayout(marble)).toMatch(/^v1_1600\.750\.marble_/)
    for (const l of [oak, marble]) expect(decodeLayout(catalog, encodeLayout(l))).toMatchObject({ ok: true, changed: false, layout: { desk: l.desk } })
    expect(decodeLayout(catalog, 'v1_1600.750.lava')).toMatchObject({ ok: true, changed: true, layout: { desk: { top: 'oak' } } })
  })
})

describe('desk arm', () => {
  const armed = (id = QHD) => setMode(catalog, build(id), 1, 'arm').layout
  const held = (l: ReturnType<typeof build>, uid = 1) => { const m = get(l, uid); return armReaches(specOf(catalog, m), m, m.arm!, l.desk) }
  const joints = (l: ReturnType<typeof build>) => { const m = get(l, 1); return armPose(specOf(catalog, m), m, l.desk) }

  it('holds every monitor where it already is', () => {
    for (const id of catalog.keys()) {
      const before = get(setMode(catalog, build(id), 1, 'mount').layout, 1), l = armed(id), m = get(l, 1)
      expect(m, id).toMatchObject({ x: before.x, y: before.y, mode: 'mount' })
      // Deep bodies come forward a little so that the arm fits behind them.
      expect(m.z, id).toBeGreaterThanOrEqual(before.z)
      expect(m.z - before.z, id).toBeLessThan(specOf(catalog, m).bodyDepthMm < 75 ? 0.1 : 60)
      expect(held(l), id).toBe(true)
    }
  })
  it('keeps every monitor off the desk in any orientation and tilt', () => {
    for (const id of catalog.keys()) {
      let l = armed(id)
      for (let turn = 0; turn < 4; turn++, l = rotateMonitor(catalog, l, 1).layout)
        for (const tilt of [-30, -15, 0, 15, 30]) {
          const n = setTilt(catalog, l, 1, tilt), m = get(n, 1)
          expect(held(n), `${id} ${turn} ${tilt}`).toBe(true)
          expect(bodyBounds(specOf(catalog, m), m).minY, `${id} ${turn} ${tilt}`).toBeGreaterThan(-0.2)
        }
    }
  })
  it('draws both links at half the arm length', () => {
    for (const to of [{ x: 0 }, { x: 260 }, { x: -260 }, { y: 520 }, { z: 100 }]) {
      const l = moveMonitor(catalog, armed(), 1, to), p = joints(l), half = get(l, 1).arm!.length / 2
      expect(Math.hypot(p.elbow.x - p.post.x, p.elbow.z - p.post.z)).toBeCloseTo(half, 0)
      expect(Math.hypot(p.end.x - p.elbow.x, p.end.y - p.elbow.y - 36, p.end.z - p.elbow.z)).toBeCloseTo(half, 0)
    }
  })
  it('keeps the elbow behind the screen', () => {
    for (const x of [-300, 0, 300]) for (const y of [200, 800]) for (const angle of [-30, 0, 30]) for (const length of [ARM.min, ARM.max]) {
      let l = setAngle(catalog, moveMonitor(catalog, armed(), 1, { x, y }), 1, angle)
      l = setArm(catalog, l, 1, { length })
      const m = get(l, 1), p = joints(l), rad = (angle * Math.PI) / 180
      const ahead = (p.elbow.x - m.x) * Math.sin(rad) + (p.elbow.z - m.z) * Math.cos(rad)
      expect(ahead, `${x} ${y} ${angle} ${length}`).toBeLessThan(-specOf(catalog, m).bodyDepthMm)
    }
  })
  it('stops a monitor at the end of the arm, in the direction it was moved', () => {
    const l = armed(), start = get(l, 1)
    const right = get(moveMonitor(catalog, l, 1, { x: 1500 }), 1)
    expect(right.x).toBeGreaterThan(450); expect(right.x).toBeLessThan(500)
    expect(right).toMatchObject({ y: start.y, z: start.z })
    const front = get(moveMonitor(catalog, l, 1, { z: 600 }), 1)
    expect(front.z).toBeGreaterThan(250); expect(front.z).toBeLessThan(300)
    expect(front).toMatchObject({ x: start.x, y: start.y })
    const up = get(moveMonitor(catalog, l, 1, { y: 1500 }), 1)
    expect(up.y).toBe(800)
    expect(up).toMatchObject({ x: start.x, z: start.z })
  })
  it('never moves the monitor when the arm or clamp changes', () => {
    const l = moveMonitor(catalog, armed(), 1, { x: 300 }), at = get(l, 1)
    for (const change of [{ length: 0 }, { length: 5000 }, { clampX: -5000 }, { clampX: 5000 }]) {
      const n = setArm(catalog, l, 1, change)
      expect(get(n, 1)).toMatchObject({ x: at.x, y: at.y, z: at.z })
      expect(held(n)).toBe(true)
    }
    expect(get(setArm(catalog, l, 1, { length: 5000 }), 1).arm!.length).toBe(ARM.max)
  })
  it('keeps the monitor fixed on both sides of the minimum arm reach', () => {
    const l = moveMonitor(catalog, armed(), 1, { x: 100, z: -223 })
    for (const clampX of [100, 200]) {
      const next = setArm(catalog, l, 1, { clampX })
      expect(get(next, 1)).toMatchObject({ x: 100, z: -223, y: get(l, 1).y })
      expect(held(next)).toBe(true)
      if (clampX === 200) expect(get(next, 1).arm!.clampX).toBe(200)
    }
  })
  it('goes away with a stand or plain mount, and is copied with its monitor', () => {
    const l = armed()
    expect(get(setMode(catalog, l, 1, 'mount').layout, 1)).not.toHaveProperty('arm')
    expect(get(setMode(catalog, l, 1, 'stand').layout, 1)).not.toHaveProperty('arm')
    const two = duplicateMonitor(catalog, l, 1).layout
    expect(get(two, 2).arm).toBeDefined()
    expect(held(two, 2)).toBe(true)
  })
  it('keeps working, and survives a link, through random changes', () => {
    let seed = 7
    const random = (lo: number, hi: number) => { seed = (seed * 16807) % 2147483647; return lo + (seed / 2147483647) * (hi - lo) }
    for (const id of ['generic-27-qhd', 'samsung-odyssey-neo-g9-g95nc', 'lg-28mq780', 'dell-u2723qe']) {
      let l = armed(id)
      for (let i = 0; i < 300; i++) {
        l = [
          () => moveMonitor(catalog, l, 1, { x: random(-2000, 2000) }), () => moveMonitor(catalog, l, 1, { y: random(0, 1800) }),
          () => moveMonitor(catalog, l, 1, { z: random(-600, 600) }), () => setAngle(catalog, l, 1, random(-90, 90)),
          () => setTilt(catalog, l, 1, random(-30, 30)), () => rotateMonitor(catalog, l, 1).layout,
          () => setArm(catalog, l, 1, { length: random(200, 800) }), () => setArm(catalog, l, 1, { clampX: random(-1500, 1500) }),
          () => setDesk(catalog, l, { width: random(800, 3000), depth: random(500, 1200) }),
        ][Math.floor(random(0, 9))]()
        const m = get(l, 1)
        expect(held(l), `${id} step ${i}`).toBe(true)
        expect(bodyBounds(specOf(catalog, m), m).minY).toBeGreaterThan(-0.2)
        expect(Object.values(joints(l)).every((p) => Number.isFinite(p.x + p.y + p.z))).toBe(true)
        expect(decodeLayout(catalog, encodeLayout(l))).toMatchObject({ ok: true, changed: false, layout: l })
      }
    }
  })
  it('reads arms from links, and repairs impossible ones', () => {
    expect(encodeLayout(armed())).toMatch(/_generic-27-qhd\.a500x0\./)
    const r = decodeLayout(catalog, 'v1_1600.750_generic-27-qhd.a99999x-9000.0.4000.0.0.0.0.color')
    expect(r).toMatchObject({ ok: true, changed: true })
    if (r.ok) { expect(get(r.layout, 1).arm).toEqual({ length: 700, clampX: -750 }); expect(held(r.layout)).toBe(true) }
    expect(decodeLayout(catalog, 'v1_1600.750_generic-27-qhd.a600.0.4000.0.0.0.0.color').ok).toBe(false)
  })
})

describe('shared desk arm', () => {
  type L = ReturnType<typeof build>
  const pair = (a = QHD, b = QHD) => shareArm(catalog, setMode(catalog, build(a, b), 1, 'arm').layout, 1, 2).layout
  /** Every partner points back, shares the clamp and is within reach. */
  const sound = (l: L) => l.monitors.every((m) => {
    if (!m.arm) return true
    const o = l.monitors.find((x) => x.uid === m.arm!.with)
    return armReaches(specOf(catalog, m), m, m.arm, l.desk) && (m.arm.with === undefined || (o?.arm?.with === m.uid && o.arm.clampX === m.arm.clampX))
  })

  it('holds two monitors side by side where they already are', () => {
    const before = setMode(catalog, build(QHD, QHD), 1, 'arm').layout, l = pair()
    for (const uid of [1, 2]) expect(get(l, uid)).toMatchObject({ x: get(before, uid).x, z: get(before, uid).z, mode: 'mount', arm: { with: 3 - uid } })
    expect(get(l, 1).arm!.clampX).toBe(Math.round((get(l, 1).x + get(l, 2).x) / 2))
    expect(sound(l)).toBe(true)
  })
  it('moves the clamp for both, and heights and lengths for one', () => {
    const l = setArm(catalog, pair(), 1, { length: 700 }), n = setArm(catalog, l, 1, { clampX: get(l, 1).arm!.clampX - 20 })
    expect(get(l, 2).arm!.length).toBe(get(pair(), 2).arm!.length)
    expect(sound(n)).toBe(true)
    const up = moveMonitor(catalog, l, 1, { y: 700 })
    expect(get(up, 1).y).toBe(700)
    expect(get(up, 2)).toEqual(get(l, 2))
  })
  it('respects the partner’s minimum reach when moving a shared clamp', () => {
    const l = moveMonitor(catalog, pair(), 2, { x: 410, z: -223 })
    const next = setArm(catalog, l, 1, { clampX: 410 })
    expect(sound(next)).toBe(true)
    for (const m of l.monitors) {
      expect(get(next, m.uid)).toMatchObject({ x: m.x, y: m.y, z: m.z, arm: { clampX: 350 } })
    }
  })
  it('leaves a single arm when either monitor goes', () => {
    const l = pair(), clampX = get(l, 1).arm!.clampX
    for (const n of [deleteMonitor(l, 1), setMode(catalog, l, 1, 'stand').layout, setMode(catalog, l, 1, 'mount').layout]) {
      expect(get(n, 2).arm).toEqual({ length: get(l, 2).arm!.length, clampX })
      expect(get(n, 2)).toMatchObject({ x: get(l, 2).x, y: get(l, 2).y, z: get(l, 2).z })
    }
    const apart = shareArm(catalog, l, 1, null).layout
    expect(get(apart, 1).arm).not.toHaveProperty('with')
    expect(get(apart, 2).arm!.clampX).toBe(Math.round(get(l, 2).x))
    expect(sound(apart)).toBe(true)
  })
  it('never joins a copy or a third monitor to the pair', () => {
    const l = duplicateMonitor(catalog, pair(), 1).layout
    expect(get(l, 3).arm).not.toHaveProperty('with')
    const n = shareArm(catalog, l, 1, 3).layout
    expect(get(n, 1).arm!.with).toBe(3)
    expect(get(n, 2).arm).not.toHaveProperty('with')
    expect(sound(n)).toBe(true)
  })
  it('stays sound and survives links through random changes', () => {
    let seed = 11
    const random = (lo: number, hi: number) => { seed = (seed * 16807) % 2147483647; return lo + (seed / 2147483647) * (hi - lo) }
    let l = duplicateMonitor(catalog, pair(QHD, 'samsung-odyssey-neo-g9-g95nc'), 1).layout
    for (let i = 0; i < 800; i++) {
      const uid = 1 + Math.floor(random(0, 3)), other = 1 + Math.floor(random(0, 3))
      l = [
        () => moveMonitor(catalog, l, uid, { x: random(-1500, 1500), y: random(0, 1200) }), () => moveMonitor(catalog, l, uid, { z: random(-600, 600) }),
        () => setAngle(catalog, l, uid, random(-90, 90)), () => setArm(catalog, l, uid, { length: random(200, 800) }),
        () => setArm(catalog, l, uid, { clampX: random(-1500, 1500) }), () => setDesk(catalog, l, { width: random(800, 3000), depth: random(500, 1200) }),
        () => shareArm(catalog, l, uid, other).layout, () => shareArm(catalog, l, uid, null).layout,
        () => setMode(catalog, l, uid, (['stand', 'arm', 'arm', 'mount'] as const)[Math.floor(random(0, 4))]).layout, () => rotateMonitor(catalog, l, uid).layout,
      ][Math.floor(random(0, 10))]()
      expect(sound(l), `step ${i}`).toBe(true)
      expect(decodeLayout(catalog, encodeLayout(l))).toMatchObject({ ok: true, changed: false, layout: l })
    }
  })
  it('reads partners from links only when both sides agree', () => {
    const text = encodeLayout(pair())
    expect(text).toMatch(/\.a\d+x\d+w2\..*\.a\d+x\d+w1\./)
    for (const [from, to] of [['w1.', '.'], ['w1.', 'w2.'], ['w1.', 'w9.'], ['w2.', 'w1.']]) {
      const r = decodeLayout(catalog, text.replace(from, to))
      expect(r).toMatchObject({ ok: true, changed: true })
      if (r.ok) expect(r.layout.monitors.every((m) => m.arm!.with === undefined)).toBe(true)
    }
    // A skipped monitor doesn't shift the others.
    const [v, desk, a, b] = text.split('_')
    const r = decodeLayout(catalog, [v, desk, 'no-such-monitor.s.0.0.0.0.0.0.color', a.replace('w2', 'w3'), b.replace('w1', 'w2')].join('_'))
    if (r.ok) expect(r.layout.monitors.map((m) => m.arm!.with)).toEqual([2, 1])
    else expect.unreachable()
  })
})

describe('mount collisions', () => {
  const pair = patch(patch(build(QHD, QHD), 1, { mode: 'mount' }), 2, { mode: 'mount', x: 0 })
  it('detects a plate touching another body only beyond the overlap tolerance', () => {
    // The first body ends at -185 and its plate ends at -197.
    expect(findOverlaps(catalog, patch(pair, 2, { z: -196 }))).toEqual([])
    expect(findOverlaps(catalog, patch(pair, 2, { z: -195 }))).toEqual([{ kind: 'overlap', a: 1, b: 2, hardware: true }])
  })
  it('detects an arm crossing a second monitor behind the first', () => {
    const l = patch(pair, 2, { z: -310 })
    expect(findOverlaps(catalog, l)).toEqual([])
    const armed = setMode(catalog, l, 1, 'arm').layout
    expect(findOverlaps(catalog, armed)).toEqual([{ kind: 'overlap', a: 1, b: 2, hardware: true }])
    expect(findOverlaps(catalog, moveMonitor(catalog, armed, 2, { y: 900 }))).toEqual([])
  })
  it('allows intended contact at a shared post but flags independent clamps in the same place', () => {
    const armed = setMode(catalog, build(QHD, QHD), 1, 'arm').layout
    const shared = shareArm(catalog, armed, 1, 2).layout
    expect(findOverlaps(catalog, shared)).toEqual([])
    const separate = shared.monitors.map(m => ({ ...m, arm: { length: m.arm!.length, clampX: m.arm!.clampX } }))
    expect(findOverlaps(catalog, { ...shared, monitors: separate })).toHaveLength(1)
  })
  it('folds two default arms the same way, so no identical pair side by side is flagged', () => {
    for (const id of catalog.keys()) {
      const l = [1, 2].reduce((at, uid) => setMode(catalog, at, uid, 'arm').layout, build(id, id))
      const [a, b] = l.monitors.map((m) => { const p = armPose(specOf(catalog, m), m, l.desk); return Math.sign(p.elbow.x - p.post.x) })
      expect(b, id).toBe(a)
      expect(findOverlaps(catalog, l), id).toEqual([])
    }
  })
  it('keeps the gap between screens when only their arms touch', () => {
    let l = [1, 2].reduce((at, uid) => setMode(catalog, at, uid, 'arm').layout, build(QHD, QHD))
    l = moveMonitor(catalog, l, 2, { x: get(l, 2).x + 20 })
    l = setArm(catalog, l, 2, { clampX: 250 })
    expect(findOverlaps(catalog, l)).toEqual([{ kind: 'overlap', a: 1, b: 2, hardware: true }])
    expect(findGaps(catalog, l)).toMatchObject([{ kind: 'side', overlapping: false }])
    expect(findGaps(catalog, l)[0].body).toBeCloseTo(20)
    // Once the bodies meet as well, the gap gives way again.
    l = patch(l, 2, { x: get(l, 2).x - 40 })
    expect(findOverlaps(catalog, l)).toMatchObject([{ hardware: false }])
    expect(findGaps(catalog, l)).toMatchObject([{ overlapping: true }])
  })
})
