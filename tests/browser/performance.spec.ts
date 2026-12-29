import { expect, test } from '@playwright/test'

test('T17 dragging stays above 50 frames per second', async ({ page }) => {
  // Needs a real graphics chip, which CI machines don't have. Run it alone for a fair reading.
  test.skip(!!process.env.CI)
  await page.setViewportSize({ width: 1920 + 570, height: 1080 + 60 })
  await page.goto('/')
  await page.waitForFunction(() => (window as any).__app)
  const r = await page.evaluate(async () => {
    const { store, view } = (window as any).__app
    const ids = ['49-dqhd-curved', '38-uw-curved', '34-uwqhd-curved', '27-qhd', '24-fhd', '32-4k', '27-4k-slim', '24-wuxga']
    const content = ['code', 'web', 'spreadsheet', 'wallpaper-1', 'code', 'web', 'identify', 'spreadsheet']
    ids.forEach((id, i) => { store.add(`generic-${id}`); store.setContent(content[i], i + 1) })
    store.setDimensions(true)
    view.setView('Perspective', false)
    await new Promise((done) => setTimeout(done, 1500))
    const frames: number[] = [], work: number[] = []
    let last = 0
    store.begin()
    await new Promise<void>((done) => {
      const tick = (t: number) => {
        if (last) frames.push(t - last)
        last = t
        const w = performance.now()
        store.drag(1, { x: Math.sin(frames.length / 40) * 400 }, { x: true, y: false }, true)
        work.push(performance.now() - w)
        if (frames.length < 300) requestAnimationFrame(tick)
        else done()
      }
      requestAnimationFrame(tick)
    })
    store.end()
    const sorted = (a: number[]) => a.sort((x, y) => x - y)
    sorted(frames); sorted(work)
    const gl = view.renderer.getContext(), info = gl.getExtension('WEBGL_debug_renderer_info')
    return {
      scene: [view.host.clientWidth, view.host.clientHeight], fps: 1000 / (frames.reduce((a, b) => a + b) / frames.length),
      frameP95: frames[285], frameMax: frames[299], workMedian: work[150], workP95: work[285],
      gpu: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'unknown',
    }
  })
  console.log(JSON.stringify(r))
  expect(r.fps).toBeGreaterThanOrEqual(50)
})
