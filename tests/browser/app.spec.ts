import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

const QHD = 'generic-27-qhd'
const monitors = (page: Page) => page.evaluate(() => (window as any).__app.store.get().layout.monitors as any[])
const run = (page: Page, fn: string) => page.evaluate(`{ const { store, view } = window.__app; ${fn} }`)
const open = async (page: Page, hash = '') => {
  await page.goto('/' + hash)
  await expect(page.locator('.scene canvas')).toBeVisible()
  await page.waitForFunction(() => (window as any).__app)
}
/** Where a monitor's center is on screen. */
const at = (page: Page, uid: number) => page.evaluate((id) => {
  const { view } = (window as any).__app
  view.camera.updateMatrixWorld()
  const p = view.monitors.get(id).group.position.clone().project(view.camera)
  const r = view.renderer.domElement.getBoundingClientRect()
  return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height }
}, uid)
const drag = async (page: Page, from: { x: number; y: number }, dx: number, dy: number) => {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + dx / 2, from.y + dy / 2, { steps: 4 })
  await page.mouse.move(from.x + dx, from.y + dy, { steps: 4 })
  await page.mouse.up()
}

test('T14 exports 2560 px images, with dimension lines only when they are on', async ({ page }) => {
  await open(page)
  await run(page, `store.add('${QHD}'); store.add('${QHD}')`)
  const save = async () => {
    const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export image' }).click()])
    expect(d.suggestedFilename()).toMatch(/^monitor-layout-\d{4}-\d\d-\d\d\.png$/)
    return readFileSync(await d.path())
  }
  /** Counts pixels near a color in a PNG. */
  const count = (png: Buffer, rgb: number[]) => page.evaluate(async ([b64, c]) => {
    const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob())
    const canvas = new OffscreenCanvas(image.width, image.height), ctx = canvas.getContext('2d')!
    ctx.drawImage(image, 0, 0)
    const d = ctx.getImageData(0, 0, image.width, image.height).data
    let n = 0
    for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - c[0]) + Math.abs(d[i + 1] - c[1]) + Math.abs(d[i + 2] - c[2]) < 12) n++
    return n
  }, [png.toString('base64'), rgb] as const)

  const plain = await save()
  expect(plain.readUInt32BE(16)).toBe(2560)
  expect(await count(plain, [0x1f, 0x6f, 0xeb])).toBeLessThan(20) // selection blue
  const same = await save()
  expect(same.equals(plain)).toBe(true)
  await page.getByRole('button', { name: 'Dimensions' }).click()
  const lines = await save()
  expect(lines.readUInt32BE(16)).toBe(2560)
  expect(await count(lines, [0x1d, 0x21, 0x26])).toBeGreaterThan((await count(plain, [0x1d, 0x21, 0x26])) + 1000)
})

test('T15 works with only the keyboard', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await open(page)
  const tabTo = async (name: string) => {
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press('Tab')
      if (await page.evaluate((n) => (document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent ?? '').startsWith(n), name)) return
    }
    throw new Error(`Could not reach ${name}`)
  }
  await tabTo('Add 27-inch QHD')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  expect(await monitors(page)).toHaveLength(2)
  await tabTo('3D desk')
  const before = (await monitors(page))[1]
  for (const k of ['ArrowRight', 'w', 'Shift+S', ']', ']']) await page.keyboard.press(k)
  const after = (await monitors(page))[1]
  expect(after.angle).toBe(2)
  expect(after.x).toBeGreaterThan(before.x)
  await tabTo('Copy link')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Link copied.')).toBeVisible()
  const link = await page.evaluate(() => navigator.clipboard.readText())
  expect(link).toContain('#v1_1600.750_generic-27-qhd')
  await page.goto('about:blank')
  await page.goto(link)
  await page.waitForFunction(() => (window as any).__app)
  expect((await monitors(page))[1]).toEqual(after)
})

test('T16 searches 100 monitors without delay', async ({ page }) => {
  const base = JSON.parse(readFileSync('public/catalog.json', 'utf8'))
  await page.route('**/catalog.json', (r) => r.fulfill({ json: Array.from({ length: 100 }, (_, i) => ({ ...base[i % 10], id: `m-${i}`, name: `Model ${i}` })) }))
  await open(page)
  await expect(page.locator('.catalog li')).toHaveCount(100)
  const ms = await page.evaluate(async () => {
    const input = document.querySelector<HTMLInputElement>('.search')!
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    const t = performance.now()
    set.call(input, 'model 42')
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r)))
    return performance.now() - t
  })
  await expect(page.locator('.catalog li')).toHaveCount(1)
  expect(ms).toBeLessThan(150)
})

test('T18 dragging never changes depth, and W and S do', async ({ page }) => {
  for (const mode of ['stand', 'mount'] as const) {
    await open(page)
    await run(page, `store.add('${QHD}'); store.setMode(1, '${mode}'); store.setSnapping(false)`)
    for (const preset of ['Perspective', 'Front', 'Top']) {
      await run(page, `view.setView('${preset}', false)`)
      const [before] = await monitors(page)
      await drag(page, await at(page, 1), 70, -40)
      const [after] = await monitors(page)
      expect(after.z).toBe(before.z)
      expect(after.x).not.toBe(before.x)
      if (mode === 'mount' && preset !== 'Top') expect(after.y).toBeGreaterThan(before.y)
      else expect(after.y).toBe(before.y)
      await page.keyboard.press('w')
      expect((await monitors(page))[0].z).toBeCloseTo(before.z - 10, 5)
      await page.keyboard.press('s')
      expect((await monitors(page))[0].z).toBeCloseTo(before.z, 5)
    }
  }
})

test('snaps while dragging, shows a guide, and Alt turns it off', async ({ page }) => {
  await open(page)
  await run(page, `store.add('${QHD}'); store.add('${QHD}'); store.move(2, { x: 700 }); view.setView('Front', false)`)
  const p = await at(page, 2)
  const mm = await page.evaluate(() => { const { store } = (window as any).__app; const m = store.get().layout.monitors[1]; return 1 / store.toPx(m, { ...m, x: m.x + 1 }) })
  await page.mouse.move(p.x, p.y)
  await page.mouse.down()
  await page.mouse.move(p.x - (700 - 611.7 - 12) / mm, p.y, { steps: 6 })
  expect((await monitors(page))[1].x).toBe(611.7)
  expect(await page.evaluate(() => (window as any).__app.store.get().guides[0].label)).toBe('Side edges joined')
  await page.keyboard.down('Alt')
  await page.mouse.move(p.x - (700 - 611.7 - 13) / mm, p.y)
  expect((await monitors(page))[1].x).not.toBe(611.7)
  await page.keyboard.up('Alt')
  await page.mouse.up()
  await page.keyboard.press('ControlOrMeta+z')
  expect((await monitors(page))[1].x).toBe(700)
})

test('keeps the layout after a refresh, without adding history', async ({ page }) => {
  await open(page)
  const history = await page.evaluate(() => window.history.length)
  await run(page, `store.add('${QHD}'); store.setContent('code'); store.setDesk({ width: 1800 })`)
  await expect.poll(() => page.url(), { timeout: 1000 }).toContain('.code')
  await run(page, 'store.move(1, { x: 123.4 })')
  await expect.poll(() => page.url(), { timeout: 1000 }).toContain('.1234.')
  expect(await page.evaluate(() => window.history.length)).toBe(history)
  const before = await monitors(page)
  await page.reload()
  await page.waitForFunction(() => (window as any).__app)
  expect(await monitors(page)).toEqual(before)
})

test('keeps a problem link until something changes', async ({ page }) => {
  const hash = `#v1_1600.750_nope.s.0.0.0.0.0.0.off_${QHD}.s.0.2824.-1350.0.0.0.off`
  await open(page, hash)
  await expect(page.getByText("1 monitor isn't in the catalog and was skipped.")).toBeVisible()
  await page.waitForTimeout(800)
  expect(page.url()).toContain(hash)
  await run(page, 'store.move(1, { x: 50 })')
  await expect.poll(() => page.url()).not.toContain('nope')
  // Pasting another link into the same tab opens it, even a broken one.
  await page.evaluate(() => { window.location.hash = '#v9_x' })
  await expect(page.getByText(/couldn't be opened/)).toBeVisible()
  expect(await monitors(page)).toHaveLength(0)
  expect(page.url()).toContain('#v9_x')
})

test('shows a selectable link when the clipboard is unavailable', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
  await open(page)
  await run(page, `store.add('${QHD}')`)
  await page.getByRole('button', { name: 'Copy link' }).click()
  await expect(page.getByRole('textbox', { name: 'Link' })).toHaveValue(/#v1_1600\.750_generic/)
})

test('lists warnings, counts them and brings both monitors into view', async ({ page }) => {
  await open(page)
  await run(page, `store.add('${QHD}'); store.add('${QHD}'); store.move(2, { x: 300 })`)
  await page.getByRole('button', { name: '1 warning' }).click()
  await expect(page.locator('#warnings')).toBeFocused()
  await page.getByRole('button', { name: '27-inch QHD (1) and 27-inch QHD (2) overlap.' }).click()
  await expect(page.getByRole('heading', { name: '1. 27-inch QHD' })).toBeVisible()
  await expect(page.getByText(/^Warning: .*overlap/)).toBeAttached()
})

test('offers a retry when the catalog fails', async ({ page }) => {
  let fail = true
  await page.route('**/catalog.json', (r) => (fail ? r.abort() : r.continue()))
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText("couldn't be loaded")
  fail = false
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.locator('.scene canvas')).toBeVisible()
})

test('says so when 3D graphics are unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: any[]) {
      return type.startsWith('webgl') ? null : (original as any).call(this, type, ...rest)
    } as any
  })
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText("can't display 3D graphics")
})

test('is view-only on small screens', async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 900 })
  await open(page, `#v1_1600.750_${QHD}.s.0.2824.-1350.0.0.0.web`)
  await expect(page.getByText(/use a screen at least 1,024 pixels wide/)).toBeVisible()
  await expect(page.getByRole('button', { name: /^Add/ })).toHaveCount(0)
  const before = await monitors(page)
  await drag(page, await at(page, 1), 80, 0)
  await page.mouse.click((await at(page, 1)).x, (await at(page, 1)).y)
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Delete')
  expect(await monitors(page)).toEqual(before)
  await expect(page.getByText('Height off the desk')).toBeVisible()
})

test('stops drawing when idle and stays on its own domain', async ({ page }) => {
  const outside: string[] = []
  page.on('request', (r) => { if (!/^(http:\/\/localhost:5198|data:|blob:)/.test(r.url())) outside.push(r.url()) })
  await open(page)
  await run(page, `store.add('${QHD}')`)
  await page.waitForTimeout(500)
  const frames = () => page.evaluate(() => (window as any).__app.view.frames)
  const n = await frames()
  await page.waitForTimeout(500)
  expect(await frames()).toBe(n)
  expect(outside).toEqual([])
})
