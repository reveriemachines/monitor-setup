import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'

const QHD = 'generic-27-qhd'
/** One second, except on GitHub, where drawing in software can freeze the page for longer than that. */
const SOON = process.env.CI ? 20_000 : 1000
const monitors = (page: Page) => page.evaluate(() => (window as any).__app.store.get().layout.monitors as any[])
const run = (page: Page, fn: string) => page.evaluate(`{ const { store, view } = window.__app; ${fn} }`)
const open = async (page: Page, hash = '') => {
  await page.goto('/' + hash)
  await expect(page.locator('.scene canvas')).toBeVisible()
  await page.waitForFunction(() => (window as any).__app)
}
/** Notes every message as it appears, so that a test can't miss one that goes away while the page is busy. */
const recordMessages = async (page: Page) => {
  await page.addInitScript(() => {
    const seen: string[] = (window as any).__messages = []
    new MutationObserver(() => {
      const text = document.querySelector('.messages')?.textContent
      if (text && text !== seen.at(-1)) seen.push(text)
    }).observe(document, { subtree: true, childList: true, characterData: true })
  })
  return () => page.evaluate(() => (window as any).__messages.join(' | ') as string)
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
  const messages = await recordMessages(page)
  await open(page)
  const tabTo = async (name: string) => {
    for (let i = 0; i < 150; i++) {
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
  await expect.poll(messages).toContain('Link copied.')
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

test('filters the catalog by brand, diagonal and screen size', async ({ page }) => {
  await open(page)
  const rows = page.locator('.catalog li')
  const all = await rows.count()
  await run(page, `store.setUnit('cm')`)
  await page.getByLabel('Brand').selectOption('Dell')
  await expect(rows.first()).toContainText('Dell')
  await page.getByLabel('Diagonal from, in').fill('32')
  await page.getByLabel('Screen width from, cm').fill('75')
  await page.getByLabel('Screen height to, cm').fill('33.8')
  await expect(rows).toHaveCount(3) // AW3423DWF, AW3425DW and U3425WE
  // Typed sizes follow the unit switch, and typing never moves a monitor or triggers a shortcut.
  await run(page, `store.setUnit('in')`)
  await expect(page.getByLabel('Screen width from, in')).toHaveValue('29.5')
  await expect(rows).toHaveCount(3)
  await page.getByLabel('Diagonal to, in').fill('20')
  await expect(page.getByText('No monitors match.')).toBeVisible()
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(rows).toHaveCount(all)
  // The long list scrolls inside its panel, never the page.
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(0)
  expect(await monitors(page)).toHaveLength(0)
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
  await expect.poll(() => page.url(), { timeout: SOON }).toContain('.code')
  await run(page, 'store.move(1, { x: 123.4 })')
  await expect.poll(() => page.url(), { timeout: SOON }).toContain('.1234.')
  expect(await page.evaluate(() => window.history.length)).toBe(history)
  const before = await monitors(page)
  await page.reload()
  await page.waitForFunction(() => (window as any).__app)
  expect(await monitors(page)).toEqual(before)
})

test('keeps a problem link until something changes', async ({ page }) => {
  const hash = `#v1_1600.750_nope.s.0.0.0.0.0.0.off_${QHD}.s.0.2824.-1350.0.0.0.off`
  const messages = await recordMessages(page)
  await open(page, hash)
  await expect.poll(messages).toContain("1 monitor isn't in the catalog and was skipped.")
  await page.waitForTimeout(800)
  expect(page.url()).toContain(hash)
  await run(page, 'store.move(1, { x: 50 })')
  await expect.poll(() => page.url()).not.toContain('nope')
  // Pasting another link into the same tab opens it, even a broken one.
  await page.evaluate(() => { window.location.hash = '#v9_x' })
  await expect.poll(messages).toContain("couldn't be opened")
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

test('shows a picture for every monitor, drawn as the list scrolls', async ({ page }) => {
  await open(page)
  const items = page.locator('.catalog li')
  const n = await items.count()
  await expect(items.first().locator('img')).toBeVisible()
  expect(await page.locator('.catalog img').count()).toBeLessThan(n)
  for (let i = 0; i < n; i++) {
    await items.nth(i).scrollIntoViewIfNeeded()
    await expect(items.nth(i).locator('img')).toHaveAttribute('src', /^data:image\/png/)
  }
})

test('changes the room without touching the layout, and remembers it', async ({ page }) => {
  await open(page)
  await run(page, `store.add('${QHD}')`)
  await expect.poll(() => page.url()).toContain(QHD)
  const url = page.url(), before = await monitors(page)
  const room = page.getByRole('combobox', { name: 'Room' })
  await expect(room).toHaveValue('window')
  const sizes: string[] = []
  for (const id of ['concrete', 'slats']) {
    await room.selectOption(id)
    expect(await page.evaluate(() => (window as any).__app.view.room.id)).toBe(id)
    sizes.push(await page.evaluate(() => (window as any).__app.view.room.group.children.slice(0, 5).map((m: any) => m.position.toArray().join()).join('|')))
  }
  expect(sizes[0]).toBe(sizes[1])
  expect(await monitors(page)).toEqual(before)
  await page.waitForTimeout(700)
  expect(page.url()).toBe(url)
  await page.reload()
  await page.waitForFunction(() => (window as any).__app)
  await expect(room).toHaveValue('slats')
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
  const frames = () => page.evaluate(() => (window as any).__app.view.frames)
  // No new frame for half a second. If drawing never stopped, this would never pass.
  await expect.poll(async () => { const n = await frames(); await page.waitForTimeout(500); return (await frames()) - n }).toBe(0)
  expect(outside).toEqual([])
})

test('movement keys work right after using any control with the mouse', async ({ page }) => {
  await open(page)
  const pressW = async () => {
    const [before] = await monitors(page)
    await page.keyboard.press('w')
    const [after] = await monitors(page)
    expect(after.z).toBeCloseTo(before.z - 10, 5)
    expect(after.content).toBe(before.content)
  }
  await page.getByRole('button', { name: 'Add 27-inch QHD' }).click()
  await pressW()
  for (const name of ['Mount', 'Front', 'Snapping', 'Rotate clockwise']) {
    if (name === 'Front') await page.getByRole('button', { name: 'View', exact: true }).click()
    await page.getByRole('button', { name, exact: true }).click()
    await pressW()
  }
  const box = (await page.getByRole('slider', { name: 'Angle' }).boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 3, box.y + 60, { steps: 4 }) // Let go outside the slider.
  await page.mouse.up()
  expect((await monitors(page))[0].angle).toBeLessThan(0)
  await pressW()
  // Keyboard users keep their place.
  await page.getByRole('button', { name: 'Snapping' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Snapping' })).toBeFocused()
})

test('the View menu works with the keyboard and closes with Escape', async ({ page }) => {
  await open(page)
  await run(page, `store.add('${QHD}'); view.setView('Perspective', false)`)
  const menu = page.getByRole('button', { name: 'View', exact: true }), top = page.getByRole('button', { name: 'Top', exact: true })
  await menu.focus()
  await page.keyboard.press('Enter')
  await expect(top).toBeVisible()
  await expect(menu).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Escape')
  await expect(top).toBeHidden()
  await expect(menu).toBeFocused()
  expect(await page.evaluate(() => (window as any).__app.store.get().selected)).not.toBeNull()
  await page.keyboard.press('Enter')
  for (let i = 0; i < 3; i++) await page.keyboard.press('Tab')
  await expect(top).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(top).toBeHidden()
  await expect.poll(() => page.evaluate(() => (window as any).__app.view.elevation())).toBeGreaterThan(80)
})

test('camera views keep the desk clear of the panels', async ({ page }) => {
  for (const [width, height] of [[1440, 900], [1100, 760]]) {
    await page.setViewportSize({ width, height })
    await open(page)
    await run(page, `store.add('${QHD}'); store.add('${QHD}')`)
    for (const preset of ['Perspective', 'Front', 'Top', 'Fit']) {
      await run(page, `view.setView('${preset}', false)`)
      const hidden = await page.evaluate(() => {
        const { view, store } = (window as any).__app
        const { width: w, depth: d } = store.get().layout.desk
        const box = document.querySelector('.clear')!.getBoundingClientRect()
        view.camera.updateMatrixWorld()
        return [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]].filter(([x, z]) => {
          const p = view.controls.target.clone().set(x, 0, z).project(view.camera)
          const px = ((p.x + 1) / 2) * innerWidth, py = ((1 - p.y) / 2) * innerHeight
          return px < box.left || px > box.right || py < box.top || py > box.bottom
        })
      })
      expect(hidden, `${preset} at ${width}`).toEqual([])
    }
  }
})

test('slider numbers can be clicked and typed', async ({ page }) => {
  await open(page)
  await run(page, `store.setUnit('cm'); store.add('${QHD}')`)
  const type = async (name: RegExp, text: string, key = 'Enter') => {
    await page.getByRole('button', { name }).click()
    await page.keyboard.type(text) // Replaces the number, which starts out selected.
    await page.keyboard.press(key)
  }
  const first = async () => (await monitors(page))[0]
  const field = page.locator('.entry input')

  await type(/type angle/, '-25')
  expect((await first()).angle).toBe(-25)
  await expect(field).toHaveCount(0)
  await expect(page.locator('.scene')).toBeFocused()
  await page.keyboard.press('ControlOrMeta+z')
  expect((await first()).angle).toBe(0)

  await type(/type front to back/, '12.3 back')
  expect((await first()).z).toBeCloseTo(-123, 5)
  await type(/type front to back/, '999')
  expect((await first()).z).toBe(600)
  await type(/type front to back/, '5', 'Escape')
  expect((await first()).z).toBe(600)
  await expect(page.getByRole('heading', { name: '1. 27-inch QHD' })).toBeVisible() // Escape kept the selection.

  await type(/type tilt/, 'abc')
  await expect(field).toHaveAttribute('aria-invalid', 'true')
  await page.keyboard.press('Escape')

  // Leaving the field applies it too, and an untouched field changes nothing.
  await page.getByRole('button', { name: /type angle/ }).click()
  await field.fill('30')
  await page.getByRole('button', { name: 'Snapping' }).click()
  expect((await first()).angle).toBe(30)
  const before = await monitors(page)
  await page.getByRole('button', { name: /type height/ }).click()
  await page.keyboard.press('Enter')
  expect(await monitors(page)).toEqual(before)

  // Keyboard users keep their place.
  await page.getByRole('button', { name: /type angle/ }).focus()
  await page.keyboard.press('Enter')
  await page.keyboard.type('10')
  await page.keyboard.press('Enter')
  expect((await first()).angle).toBe(10)
  await expect(page.getByRole('button', { name: /type angle/ })).toBeFocused()

  await run(page, `store.select(null); store.setUnit('in')`)
  await type(/type width/, '60.3')
  await expect(page.getByRole('button', { name: /type width/ })).toHaveText('60.3 in')
  await page.waitForFunction(() => location.hash.includes('1532'))
  await page.reload()
  await page.waitForFunction(() => (window as any).__app)
  expect(await page.evaluate(() => (window as any).__app.store.get().layout.desk.width)).toBe(1532)
})

test('changes the desk top, with undo and links', async ({ page }) => {
  await open(page)
  const top = () => page.evaluate(() => (window as any).__app.store.get().layout.desk.top)
  const walnut = page.getByRole('button', { name: 'Walnut', exact: true })
  await walnut.click()
  await walnut.click() // Choosing it again is not a second change.
  await expect(walnut).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Undo' }).click()
  expect(await top()).toBe('oak')
  await page.getByRole('button', { name: 'Marble', exact: true }).click()
  await page.waitForFunction(() => location.hash.includes('.marble'))
  await page.reload()
  await page.waitForFunction(() => (window as any).__app)
  expect(await top()).toBe('marble')
})

test('holds a monitor on a desk arm, with drags, sliders, undo and links', async ({ page }) => {
  await open(page)
  await run(page, `store.add('dell-u2723qe')`)
  const first = async () => (await monitors(page))[0]
  await expect(page.locator('.side')).toContainText('9.9 lb without stand, 14.6 lb with stand')
  await page.getByRole('button', { name: 'Arm', exact: true }).click()
  expect((await first()).arm).toEqual({ length: 500, clampX: 0 })
  const arms = () => page.evaluate(() => (window as any).__app.view.arms.size)
  expect(await arms()).toBe(1)

  // A long drag stops where the arm ends, as one undo step.
  const start = await first()
  await drag(page, await at(page, 1), 500, 0)
  const end = await first()
  expect(end.x).toBeGreaterThan(300)
  expect(end.x).toBeLessThan(520)
  await page.getByRole('button', { name: 'Undo' }).click()
  expect(await first()).toEqual(start)

  await page.getByRole('slider', { name: 'Arm length' }).press('End')
  await page.getByRole('slider', { name: 'Clamp position' }).press('PageUp')
  expect((await first()).arm).toEqual({ length: 700, clampX: 10 })
  await page.waitForFunction(() => location.hash.includes('.a700x10.'))
  await page.reload()
  await page.waitForFunction(() => (window as any).__app)
  expect((await first()).arm).toEqual({ length: 700, clampX: 10 })

  await run(page, `store.select(1)`)
  await page.getByRole('button', { name: 'Mount', exact: true }).click()
  expect(await first()).not.toHaveProperty('arm')
  expect(await arms()).toBe(0)
})

test('shares one desk arm between two monitors', async ({ page }) => {
  await open(page)
  await run(page, `store.add('dell-u2723qe'); store.add('dell-u2723qe'); store.select(1)`)
  await page.getByRole('button', { name: 'Arm', exact: true }).click()
  const before = await monitors(page)
  const share = page.getByLabel('Share arm with')
  await share.selectOption({ label: '2. Dell UltraSharp U2723QE' })
  const partners = async () => (await monitors(page)).map((m) => m.arm?.with)
  expect(await partners()).toEqual([2, 1])
  /** Only one of the two draws the post and clamp. */
  const posts = () => page.evaluate(() => [...(window as any).__app.view.arms.values()].filter((a: any) => a.base.visible).length)
  await expect.poll(posts, { timeout: SOON }).toBe(1)
  await page.getByRole('button', { name: 'Undo' }).click()
  expect(await monitors(page)).toEqual(before)
  await page.getByRole('button', { name: 'Redo' }).click()

  await page.waitForFunction(() => /w2\..*w1\./.test(location.hash))
  await page.reload()
  await page.waitForFunction(() => (window as any).__app)
  expect(await partners()).toEqual([2, 1])

  await run(page, `store.select(2)`)
  await expect(share).toHaveValue('1')
  await run(page, `store.remove(1)`)
  expect((await monitors(page))[0].arm).not.toHaveProperty('with')
  await expect(share).toHaveCount(0)
  await expect.poll(posts, { timeout: SOON }).toBe(1)
})

test('Back and Forward restore written layouts and the empty address', async ({ page }) => {
  await open(page)
  await run(page, "location.hash = 'v1_1200.600'")
  const width = () => page.evaluate(() => (window as any).__app.store.get().layout.desk.width)
  await expect.poll(width).toBe(1200)
  await run(page, `store.add('${QHD}')`)
  await expect.poll(() => page.url()).toContain(QHD)
  const saved = await monitors(page)
  await run(page, "location.hash = 'v1_1800.750'")
  await expect.poll(width).toBe(1800)
  await page.goBack()
  await expect.poll(() => monitors(page)).toEqual(saved)
  await page.goBack()
  await expect.poll(width).toBe(1600)
  expect(await monitors(page)).toHaveLength(0)
  await page.goForward()
  await expect.poll(() => monitors(page)).toEqual(saved)
})

test('returning a slider to its start releases shortcuts and adds no undo step', async ({ page }) => {
  await open(page)
  await run(page, `store.add('${QHD}'); store.move(1, { z: 0 })`)
  const slider = page.getByRole('slider', { name: 'Front to back' })
  await slider.scrollIntoViewIfNeeded()
  const box = (await slider.boundingBox())!
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 30, y)
  expect((await monitors(page))[0].z).toBeGreaterThan(0)
  await page.mouse.move(x, y)
  await page.mouse.up()
  expect((await monitors(page))[0].z).toBe(0)
  await page.keyboard.press('w')
  expect((await monitors(page))[0].z).toBe(-10)
  await run(page, 'store.undo(); store.undo()')
  expect((await monitors(page))[0].z).toBe(-135)
})

test('revealing a distant overlap keeps both monitors in view after animation', async ({ page }) => {
  await open(page)
  await run(page, `
    for (const uid of [1, 2]) {
      store.add('${QHD}')
      store.setMode(uid, 'mount')
      store.move(uid, { x: 1700 + uid * 100, y: 1500, z: -135 })
    }
    store.select(null)
  `)
  await page.getByRole('button', { name: /QHD .* overlap\./ }).click()
  await page.waitForFunction(() => !(window as any).__app.view.tween)
  expect(await page.evaluate(() => {
    const { view } = (window as any).__app
    return [1, 2].every(id => view.shows(view.monitors.get(id).group.position, 1))
  })).toBe(true)
})

test('manual panning still stops before losing the desk after a preset', async ({ page }) => {
  await open(page)
  await run(page, "view.setView('Front', false); view.nudge({ panX: 40 })")
  const targetX = () => page.evaluate(() => (window as any).__app.view.controls.target.x)
  const before = await targetX()
  expect(before).toBeGreaterThan(0)
  await run(page, 'view.nudge({ panX: 5000 })')
  expect(await targetX()).toBeCloseTo(before)
})

test('Seated keeps eye height when looking up with reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await open(page)
  await run(page, `store.add('${QHD}'); store.setMode(1, 'mount'); store.move(1, { y: 1500 })
    view.setView('Perspective'); view.setView('Seated')`)
  const camera = await page.evaluate(() => (window as any).__app.view.camera.position.toArray())
  expect(camera[1]).toBeCloseTo(450)
  expect(camera[2]).toBeCloseTo(525)
})

test('a failed export restores the live camera, canvas and editing overlays', async ({ page }) => {
  await open(page)
  await run(page, `store.add('${QHD}'); view.setView('Front', false)`)
  const result = await page.evaluate(async () => {
    const { view } = (window as any).__app
    const { renderer, camera } = view
    const snapshot = () => ({
      size: [renderer.domElement.width, renderer.domElement.height],
      ratio: renderer.getPixelRatio(), offset: { ...camera.view },
      projection: camera.projectionMatrix.toArray(),
      handle: view.handle.visible, guides: view.guides.group.visible,
      outline: view.monitors.get(1).outline.visible,
    })
    const before = snapshot()
    const render = renderer.render
    renderer.render = () => {
      renderer.render = render
      throw new Error('Simulated render failure')
    }
    let error = ''
    try { await view.exportImage() } catch (e) { error = String(e) }
    const after = snapshot()
    const retry = await view.exportImage()
    return { before, after, error, type: retry.type }
  })
  expect(result.error).toContain('Simulated render failure')
  expect(result.after).toEqual(result.before)
  expect(result.type).toBe('image/png')
})

test('scene teardown releases owned resources once and disconnects the store', async ({ page }) => {
  await open(page)
  await run(page, `store.add('${QHD}')`)
  const result = await page.evaluate(() => {
    const { store, view } = (window as any).__app
    const resources = new Set([...view.legs, ...view.handle.children].flatMap(mesh => [mesh.geometry, mesh.material]))
    resources.add(view.sun.shadow)
    const counts = Array.from(resources, resource => {
      const original = resource.dispose.bind(resource)
      let count = 0
      resource.dispose = () => { count++; original() }
      return () => count
    })
    const projection = store.toPx
    view.dispose()
    store.remove(1)
    return { counts: counts.map(read => read()), disconnected: projection !== store.toPx,
      canvasRemoved: !view.renderer.domElement.isConnected, synced: view.drawn === store.get() }
  })
  expect(result.counts).toEqual(Array(8).fill(1))
  expect(result).toMatchObject({ disconnected: true, canvasRemoved: true, synced: false })
})
