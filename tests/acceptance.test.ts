import { describe, expect, it } from 'vitest'
import { loadCatalog } from '../src/core/catalog'
import { bodyBounds, specOf } from '../src/core/geometry'
import { decodeLayout, encodeLayout } from '../src/core/link'
import { findGaps, measure } from '../src/core/measure'
import { findOverlaps, findStandWarnings, findWarnings, standWarningText } from '../src/core/overlap'
import { moveMonitor, replaceMonitor, rotateBlocked, rotateMonitor, setAngle, setDesk, setMode, clampMonitor } from '../src/core/placement'
import { snapMonitor } from '../src/core/snapping'
import type { Layout, Orientation } from '../src/core/types'
import { build, catalog, CHIN, get, near, patch, QHD, rawCatalog } from './helpers'

const close = (a: number, b: number) => expect(Math.abs(a - b), `${a} should be ${b}`).toBeLessThanOrEqual(0.2)
const row3 = () => build(QHD, QHD, QHD) // 1 center, 2 right, 3 far right
/** Center, right and left monitors joined in a row. */
const wrap = () => {
  let l = row3()
  l = moveMonitor(catalog, l, 1, { x: 0 })
  l = moveMonitor(catalog, l, 2, { x: 611.7 })
  return moveMonitor(catalog, l, 3, { x: -611.7 })
}
const wrapped = () => setAngle(catalog, setAngle(catalog, wrap(), 2, -30), 3, 30)

describe('acceptance tests', () => {
  it('T1 loads the starter catalog and leaves out a bad entry', () => {
    expect(loadCatalog(rawCatalog()).problems).toEqual([])
    expect(loadCatalog(rawCatalog()).catalog.size).toBe(rawCatalog().length)
    expect(rawCatalog().filter((e) => e.placeholder)).toHaveLength(10)
    const raw = rawCatalog()
    raw[2].outerHeightMm += 10
    const bad = loadCatalog(raw)
    expect(bad.catalog.size).toBe(raw.length - 1)
    expect(bad.problems).toHaveLength(1)
    expect(bad.problems[0].id).toBe(QHD)
    expect(bad.problems[0].reason).toContain('outerHeightMm')
  })

  it('T2 draws every monitor at its outer dimensions', () => {
    for (const spec of catalog.values()) {
      const b = bodyBounds(spec, { x: 0, y: 0, z: 0, angle: 0, tilt: 0, orientation: 0 })
      // Makers round their published sizes, so real models may be up to 1 mm off.
      const tolerance = spec.placeholder ? 0.2 : 1
      expect(Math.abs(b.maxX - b.minX - spec.outerWidthMm), spec.id).toBeLessThanOrEqual(tolerance)
      expect(Math.abs(b.maxY - b.minY - spec.outerHeightMm), spec.id).toBeLessThanOrEqual(tolerance)
    }
  })

  it('T3 joins two monitors side by side', () => {
    let l = build(QHD, QHD)
    l = moveMonitor(catalog, l, 2, { x: 636, z: -130 })
    const snapped = snapMonitor(catalog, l, 2, { x: true, y: false }, near)
    expect(snapped.guides[0].label).toBe('Side edges joined')
    l = snapped.layout
    const m = measure(catalog, l)
    close(m.width, 1223.4)
    close(m.gaps[0].body, 0)
    close(m.gaps[0].screen, 14)
    expect(findOverlaps(catalog, l)).toEqual([])
  })

  it('T4 keeps shared edges joined when turning outer monitors inward', () => {
    const l = wrapped()
    const m = measure(catalog, l)
    // The specification's 1,721.2 mm counts 50 mm deep corners. Bodies now have a 15 mm edge.
    close(m.width, 1686.2)
    const blocks = loadCatalog(rawCatalog().map((e) => ({ ...e, back: { edgeMm: e.bodyDepthMm } }))).catalog
    close(measure(blocks, l).width, 1721.2)
    expect(findOverlaps(blocks, l)).toEqual([])
    expect(m.gaps).toHaveLength(2)
    m.gaps.forEach((g) => close(g.body, 0))
    expect(findOverlaps(catalog, l)).toEqual([])
  })

  it('T4 stays joined through many separate 1° changes', () => {
    let l = wrap()
    for (let a = 1; a <= 90; a++) l = setAngle(catalog, l, 2, -a)
    for (let a = 89; a >= 30; a--) l = setAngle(catalog, l, 2, -a)
    expect(findGaps(catalog, l).find((g) => g.b === 2)!.body).toBeLessThan(0.1)
  })

  it('T5 warns about overlap without blocking moves', () => {
    const l = setAngle(catalog, wrapped(), 2, 30)
    expect(get(l, 2).angle).toBe(30)
    expect(findOverlaps(catalog, l)).toEqual([{ kind: 'overlap', a: 1, b: 2, hardware: false }])
    expect(findGaps(catalog, l).find((g) => g.b === 2)!.overlapping).toBe(true)
    expect(get(moveMonitor(catalog, l, 1, { x: 50 }), 1).x).toBe(50)
    expect(get(moveMonitor(catalog, l, 2, { x: 500 }), 2).x).toBe(500)
  })

  it('T6 measures different bezels and blocks rotation on a fixed stand', () => {
    const l = build(QHD, CHIN)
    close(findGaps(catalog, l)[0].screen, 19)
    expect(rotateBlocked(specOf(catalog, get(l, 2)), get(l, 2))).toMatch(/doesn't rotate/)
    expect(rotateMonitor(catalog, l, 2).layout).toBe(l)
  })

  it('T7 raises a monitor that would go below the desk when rotated', () => {
    const l = moveMonitor(catalog, build('generic-32-4k'), 1, { y: 0 })
    close(get(l, 1).y, 251.9)
    const r = rotateMonitor(catalog, l, 1)
    close(get(r.layout, 1).y, 356.7)
    expect(get(r.layout, 1).orientation).toBe(90)
    expect(r.message).toMatch(/Raised/)
  })

  it('T8 mounts a monitor that has no stand', () => {
    const l = build('generic-28-sdqhd')
    expect(get(l, 1)).toMatchObject({ mode: 'mount', y: 400 })
    const r = setMode(catalog, l, 1, 'stand')
    expect(r.layout).toBe(l)
    expect(r.message).toMatch(/no stand/)
  })

  it('T9 measures a stacked pair, then with the upper one upside down', () => {
    let l = build(QHD, QHD)
    l = setMode(catalog, setMode(catalog, l, 1, 'mount').layout, 2, 'mount').layout
    l = moveMonitor(catalog, l, 1, { y: 300 })
    l = moveMonitor(catalog, l, 2, { x: 6, y: 670, z: -140 })
    const s = snapMonitor(catalog, l, 2, { x: true, y: true }, near)
    expect(s.guides.map((g) => g.label).sort()).toEqual(['Centers aligned', 'Stacked on top'])
    l = s.layout
    const gap = () => findGaps(catalog, l)
    expect(gap()).toHaveLength(1)
    close(gap()[0].screen, 19)
    l = rotateMonitor(catalog, rotateMonitor(catalog, l, 2).layout, 2).layout
    expect(get(l, 2).orientation).toBe(180)
    close(gap()[0].screen, 14)
  })

  it('T10 reports overhang without a stand warning', () => {
    const l = setDesk(catalog, build('generic-49-dqhd-curved'), { width: 1000 })
    const m = measure(catalog, l)
    close(m.overhangLeft, 72.1)
    close(m.overhangRight, 72.1)
    expect(findWarnings(catalog, l)).toEqual([])
  })

  it('T11 warns when a stand passes the desk edge', () => {
    const l = moveMonitor(catalog, build(QHD), 1, { x: -730 })
    const w = findStandWarnings(catalog, l)
    expect(w).toHaveLength(1)
    expect(standWarningText(w[0])).toBe('Stand is 45 mm past the left edge of the desk.')
  })

  const eight = (): Layout => {
    let l = build(QHD, 'generic-24-wuxga', 'generic-32-4k', 'generic-34-uwqhd-curved', 'generic-49-dqhd-curved', 'generic-28-sdqhd', CHIN, 'generic-38-uw-curved')
    const set = (uid: number, p: object) => {
      const m = { ...get(l, uid), ...p }
      l = replaceMonitor(l, clampMonitor(specOf(catalog, m), m))
    }
    set(1, { x: -123.4, z: 10.1, angle: -37, tilt: 11, orientation: 270 })
    set(2, { angle: 45, tilt: -5, content: 'code' })
    set(3, { orientation: 90, y: 370.3, content: 'identify' })
    set(4, { mode: 'mount', y: 1203.7, orientation: 180, tilt: -30 })
    set(5, { mode: 'mount', y: 900.9, orientation: 90, tilt: 30, angle: 90 })
    set(6, { x: -1999.9, z: -599.9, orientation: 270, content: 'off' })
    set(8, { tilt: 20, angle: -90, content: 'spreadsheet' })
    return setDesk(catalog, l, { width: 2130, depth: 910 })
  }

  it('T12 restores an 8-monitor layout exactly from a short link', () => {
    const l = eight()
    expect(new Set(l.monitors.map((m) => m.orientation)).size).toBe(4)
    expect(new Set(l.monitors.map((m) => m.mode)).size).toBe(2)
    const code = encodeLayout(l)
    const back = decodeLayout(catalog, `#${code}`)
    expect(back).toEqual({ ok: true, layout: l, notes: [], changed: false })
    expect(`https://a-fairly-long-username.github.io/monitor-setup/#${code}`.length).toBeLessThanOrEqual(2000)
    expect(encodeURI(code)).toBe(code)
  })

  it('T12 round-trips every state reachable through random edits', () => {
    let seed = 7
    const rnd = (n: number) => { seed = (seed * 16807) % 2147483647; return seed % n }
    let l = eight()
    for (let i = 0; i < 3000; i++) {
      const uid = 1 + rnd(8)
      const k = rnd(6)
      if (k === 0) l = moveMonitor(catalog, l, uid, { x: rnd(50000) / 10 - 2500, y: rnd(20000) / 10, z: rnd(14000) / 10 - 700 })
      else if (k === 1) l = setAngle(catalog, l, uid, rnd(181) - 90)
      else if (k === 2) l = rotateMonitor(catalog, l, uid).layout
      else if (k === 3) l = setMode(catalog, l, uid, rnd(2) ? 'stand' : 'mount').layout
      else if (k === 4) l = patch(l, uid, { tilt: clampMonitor(specOf(catalog, get(l, uid)), { ...get(l, uid), tilt: rnd(80) - 40 }).tilt })
      else l = snapMonitor(catalog, l, uid, { x: true, y: true }, () => 0).layout
      const m = get(l, uid)
      // A raw tilt patch may need the height moved; the app always goes through clampMonitor.
      l = replaceMonitor(l, clampMonitor(specOf(catalog, m), m))
      const b = bodyBounds(specOf(catalog, m), get(l, uid))
      expect(b.minY).toBeGreaterThan(-0.001)
      expect(b.maxY).toBeLessThan(1800.001)
      const back = decodeLayout(catalog, encodeLayout(l))
      expect(back.ok && back.layout).toEqual(l)
    }
  })

  describe('T13 handles problem links', () => {
    const good = `${QHD}.s.0.2824.-1350.0.0.0.wallpaper-1`
    const decode = (s: string) => {
      const r = decodeLayout(catalog, s)
      if (!r.ok) throw new Error('expected the link to load')
      return r
    }
    it('skips unknown monitors', () => {
      const r = decode(`#v1_1600.750_nope.s.0.0.0.0.0.0.off_${good}`)
      expect(r.layout.monitors).toHaveLength(1)
      expect(r.notes[0]).toMatch(/^1 monitor/)
      expect(r.changed).toBe(true)
    })
    it('replaces unknown content', () => {
      const r = decode(`#v1_1600.750_${good.replace('wallpaper-1', 'nope')}`)
      expect(r.layout.monitors[0].content).toBe('wallpaper-1')
      expect(r.changed).toBe(true)
    })
    it('moves values into range', () => {
      const r = decode(`#v1_99999.1_${QHD}.s.999999.-5.-999999.400.-99.45.off`)
      expect(r.layout.desk).toEqual({ width: 3000, depth: 500, top: 'oak' })
      expect(r.layout.monitors[0]).toMatchObject({ x: 2000, z: -600, angle: 90, tilt: -5 })
      expect([0, 90, 180, 270] as Orientation[]).toContain(r.layout.monitors[0].orientation)
    })
    it('loads the first 8', () => {
      const r = decode(`#v1_1600.750_${Array(9).fill(good).join('_')}`)
      expect(r.layout.monitors).toHaveLength(8)
      expect(r.notes[0]).toMatch(/first 8/)
    })
    it('rejects unreadable and newer links', () => {
      for (const s of ['#v2_1600.750', '#', '#%%%', '#<img src=x onerror=alert(1)>', '#v1', '#v1_a.b', `#v1_1600.750_${good}x_`,
        '#v1_1600.750___proto__', `#v1_1600.750_${QHD}.s.NaN.0.0.0.0.0.off`, '#' + 'v1_'.repeat(20000)])
        expect(decodeLayout(catalog, s).ok, s.slice(0, 60)).toBe(false)
    })
  })
})
