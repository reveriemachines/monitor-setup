import type { MonitorSpec, Orientation } from '../core/types'
import { isPortrait } from '../core/geometry'

/** Interfaces are laid out at 0.25 mm per pixel on every monitor, so bigger screens show more (CONT-4). */
const PX_PER_MM = 4
const MAX_TEXTURE = 4096
const SANS = "system-ui, -apple-system, 'Segoe UI', sans-serif"
const MONO = "ui-monospace, Menlo, Consolas, monospace"

type Ctx = CanvasRenderingContext2D
type Draw = (c: Ctx, w: number, h: number) => void

/* ---------- Wallpapers: original artwork, drawn once and cropped to each screen ---------- */

const ART = { w: 2400, h: 1500 }

function ridge(c: Ctx, base: number, height: number, phase: number, fill: string | CanvasGradient) {
  c.beginPath()
  c.moveTo(0, ART.h)
  for (let x = 0; x <= ART.w; x += 12) {
    const t = x / ART.w
    c.lineTo(x, base - height * (0.55 * Math.sin(t * 5 + phase) + 0.3 * Math.sin(t * 11 + phase * 2.3) + 0.12 * Math.sin(t * 23 + phase * 4)))
  }
  c.lineTo(ART.w, ART.h)
  c.fillStyle = fill
  c.fill()
}
const vertical = (c: Ctx, y0: number, y1: number, ...stops: string[]) => {
  const g = c.createLinearGradient(0, y0, 0, y1)
  stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s))
  return g
}
const sky = (c: Ctx, ...stops: string[]) => { c.fillStyle = vertical(c, 0, ART.h, ...stops); c.fillRect(0, 0, ART.w, ART.h) }
const disc = (c: Ctx, x: number, y: number, r: number, fill: string) => { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fillStyle = fill; c.fill() }

const wallpapers: Record<string, (c: Ctx) => void> = {
  'wallpaper-1': (c) => {
    sky(c, '#2f4a7a', '#c9788a', '#f6b98a', '#fbdca8')
    disc(c, 1500, 720, 130, '#fff0cf')
    ridge(c, 900, 90, 0.4, '#c98374')
    ridge(c, 1030, 120, 2.1, vertical(c, 900, 1500, '#b0645f', '#7e4553'))
    ridge(c, 1200, 130, 4.2, vertical(c, 1050, 1500, '#8a4a57', '#4f2f48'))
    ridge(c, 1390, 90, 5.6, '#38243d')
  },
  'wallpaper-2': (c) => {
    sky(c, '#06394a', '#0b6b78', '#2fa79b', '#bfe8cf')
    for (let i = 0; i < 9; i++) {
      c.globalAlpha = 0.22
      ridge(c, 420 + i * 125, 70 + i * 7, i * 0.9, i % 2 ? '#0d5566' : '#58c4b0')
    }
    c.globalAlpha = 1
  },
  'wallpaper-3': (c) => {
    sky(c, '#060a1c', '#101a3a', '#2a2f63', '#54427d')
    let seed = 11
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (let i = 0; i < 420; i++) disc(c, rnd() * ART.w, rnd() * 1000, 0.8 + rnd() * 2, `rgba(255,255,255,${0.3 + rnd() * 0.6})`)
    disc(c, 1350, 420, 95, '#e9e6f7')
    disc(c, 1390, 395, 85, '#111a3b')
    ridge(c, 1130, 160, 1.2, '#1a1c42')
    ridge(c, 1290, 130, 3.7, '#0f1129')
  },
}
const artCache = new Map<string, HTMLCanvasElement>()

function wallpaper(id: string): Draw {
  return (c, w, h) => {
    let art = artCache.get(id)
    if (!art) {
      art = document.createElement('canvas')
      art.width = ART.w
      art.height = ART.h
      wallpapers[id](art.getContext('2d')!)
      artCache.set(id, art)
    }
    const k = Math.max(w / ART.w, h / ART.h)
    c.drawImage(art, (w - ART.w * k) / 2, (h - ART.h * k) / 2, ART.w * k, ART.h * k)
  }
}

/* ---------- Interfaces ---------- */

const CODE = `import { readFile } from 'node:fs/promises'

const MINUTES = 60
const cache = new Map()

// Returns the route for a stop, or null when it has none.
export async function findRoute(stop, options = {}) {
  const key = stop.id
  if (cache.has(key)) return cache.get(key)

  const text = await readFile(options.path, 'utf8')
  const routes = JSON.parse(text)
  const match = routes.find((route) => route.stops.includes(key))

  if (!match) return null
  cache.set(key, match)
  return match
}

export function formatWait(seconds) {
  const minutes = Math.round(seconds / MINUTES)
  if (minutes < 1) return 'Arriving'
  return minutes + ' min'
}

function nextArrival(route, now) {
  for (const time of route.times) {
    if (time > now) return time - now
  }
  return null
}
`.split('\n')
const TOKEN = /(\/\/.*)|('[^']*')|\b(import|from|const|export|async|await|function|return|if|for|of|new|null)\b|\b(\d+)\b|([A-Za-z_]+(?=\())|([^\s\w']+|\w+|\s+)/g

const code: Draw = (c, w, h) => {
  c.fillStyle = '#1b1e26'; c.fillRect(0, 0, w, h)
  c.fillStyle = '#14161c'; c.fillRect(0, 0, 250, h); c.fillRect(0, 0, w, 40)
  c.fillStyle = '#1b1e26'; c.fillRect(250, 0, 170, 40)
  c.textBaseline = 'middle'
  c.font = `14px ${SANS}`
  c.fillStyle = '#d5d9e2'; c.fillText('routes.js', 274, 21)
  const files = ['src', '   app.js', '   arrivals.js', '   map.js', '   routes.js', '   stops.js', 'tests', '   arrivals.test.js', '   routes.test.js', 'package.json', 'readme.md']
  files.forEach((f, i) => {
    if (i === 4) { c.fillStyle = '#2a2f3b'; c.fillRect(0, 56 + i * 28, 250, 28) }
    c.fillStyle = i === 4 ? '#fff' : '#a4abb9'
    c.fillText(f, 20 + (f.length - f.trimStart().length) * 6, 71 + i * 28)
  })
  c.font = `15px ${MONO}`
  for (let n = 0; 62 + n * 23 < h - 30; n++) {
    const y = 66 + n * 23
    c.fillStyle = '#5d6576'; c.textAlign = 'right'; c.fillText(String(n + 1), 296, y); c.textAlign = 'left'
    let x = 320
    for (const m of CODE[n % CODE.length].matchAll(TOKEN)) {
      c.fillStyle = m[1] ? '#76808f' : m[2] ? '#a5cf8a' : m[3] ? '#c69bea' : m[4] ? '#e5ac73' : m[5] ? '#7cb4f0' : '#d5d9e2'
      c.fillText(m[0], x, y)
      x += c.measureText(m[0]).width
    }
  }
  c.fillStyle = '#2b5fae'; c.fillRect(0, h - 26, w, 26)
  c.fillStyle = '#fff'; c.font = `13px ${SANS}`; c.fillText('main      0 problems', 14, h - 12)
}

const spreadsheet: Draw = (c, w, h) => {
  const col = 112, row = 26, left = 48, top = 92
  c.fillStyle = '#fff'; c.fillRect(0, 0, w, h)
  c.fillStyle = '#1f6b4a'; c.fillRect(0, 0, w, 36)
  c.fillStyle = '#f1f3f4'; c.fillRect(0, 36, w, 30); c.fillRect(0, 66, w, 26); c.fillRect(0, 66, left, h)
  c.textBaseline = 'middle'
  c.font = `600 15px ${SANS}`; c.fillStyle = '#fff'; c.fillText('Household budget', 16, 19)
  c.font = `14px ${SANS}`; c.fillStyle = '#3c4247'; c.fillText('fx   =SUM(C2:C13)', 16, 52)
  c.strokeStyle = '#d9dde0'; c.lineWidth = 1
  c.beginPath()
  for (let x = left; x < w; x += col) { c.moveTo(x + 0.5, 66); c.lineTo(x + 0.5, h) }
  for (let y = top; y < h; y += row) { c.moveTo(0, y + 0.5); c.lineTo(w, y + 0.5) }
  c.stroke()
  const heads = ['Month', 'Rent', 'Food', 'Travel', 'Energy', 'Phone', 'Savings', 'Total']
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
  const columnName = (i: number): string => (i < 26 ? '' : columnName(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26))
  for (let i = 0; left + i * col < w; i++) {
    c.textAlign = 'center'; c.fillStyle = '#5a6167'; c.font = `13px ${SANS}`
    c.fillText(columnName(i), left + (i + 0.5) * col, 80)
    const block = i % 9
    if (block === 8) continue
    for (let r = 0; top + r * row < h; r++) {
      const y = top + (r + 0.5) * row, line = r % 15
      if (line > 13) continue
      const total = line === 13
      c.font = `${line === 0 || total ? '600 ' : ''}14px ${SANS}`
      c.fillStyle = '#23282c'
      if (block === 0) { c.textAlign = 'left'; c.fillText(line === 0 ? heads[0] : total ? 'Total' : months[line - 1], left + i * col + 8, y) }
      else {
        c.textAlign = 'right'
        const v = 40 + ((i * 97 + r * 53 + block * 311) % 900)
        c.fillText(line === 0 ? heads[block] : (total ? v * 12 : v).toLocaleString('en-US'), left + (i + 1) * col - 8, y)
      }
    }
  }
  c.textAlign = 'center'; c.fillStyle = '#5a6167'; c.font = `13px ${SANS}`
  for (let r = 0; top + r * row < h; r++) c.fillText(String(r + 1), left / 2, top + (r + 0.5) * row)
  c.strokeStyle = '#1f6b4a'; c.lineWidth = 2; c.strokeRect(left + 2 * col, top + 13 * row, col, row)
  c.textAlign = 'left'
}

const web: Draw = (c, w, h) => {
  c.fillStyle = '#e4e7eb'; c.fillRect(0, 0, w, 78)
  c.fillStyle = '#fff'; c.beginPath(); c.roundRect(12, 8, 230, 40, 8); c.fill(); c.fillRect(0, 38, w, 40)
  c.fillStyle = '#eef0f3'; c.beginPath(); c.roundRect(110, 44, Math.max(100, w - 220), 28, 14); c.fill()
  c.textBaseline = 'middle'; c.font = `14px ${SANS}`; c.fillStyle = '#333a42'
  c.fillText('Field Notes', 30, 25); c.fillText('fieldnotes.example/walks', 130, 59); c.fillText('‹    ›    ⟳', 22, 59)
  c.fillStyle = '#faf8f4'; c.fillRect(0, 78, w, h - 78)
  const page = Math.min(1160, w - 80), x0 = (w - page) / 2
  c.fillStyle = '#23342b'; c.font = `700 24px Georgia, serif`; c.fillText('Field Notes', x0, 118)
  c.font = `15px ${SANS}`; c.textAlign = 'right'; c.fillText('Walks     Birds     Maps     About', x0 + page, 118); c.textAlign = 'left'
  c.fillStyle = vertical(c, 150, 490, '#8db9a1', '#3f7360'); c.fillRect(x0, 150, page, 340)
  c.save(); c.beginPath(); c.rect(x0, 150, page, 340); c.clip()
  disc(c, x0 + page * 0.72, 250, 46, '#f7edc9')
  for (const [y, r, f] of [[620, 300, '#5c957c'], [700, 330, '#2f5d4c']] as const) for (let i = 0; i < 5; i++) disc(c, x0 + (i * page) / 4, y, r, f)
  c.restore()
  c.fillStyle = '#fff'; c.font = '700 42px Georgia, serif'; c.fillText('Ten quiet walks', x0 + 36, 220)
  c.font = `18px ${SANS}`; c.fillText('Short routes you can finish before lunch.', x0 + 36, 264)
  const cols = page > 900 ? 3 : page > 560 ? 2 : 1, gap = 28, cw = (page - gap * (cols - 1)) / cols
  const titles = ['River loop', 'Old quarry path', 'Pine ridge', 'Harbor wall', 'Meadow circuit', 'Mill stream']
  const tints = ['#c9a77c', '#8aa6bf', '#9db483', '#c48f86', '#b7ae6d', '#83aaa5']
  for (let i = 0; ; i++) {
    const x = x0 + (i % cols) * (cw + gap), y = 526 + Math.floor(i / cols) * 330
    if (y > h) break
    c.fillStyle = tints[i % 6]; c.fillRect(x, y, cw, 180)
    c.fillStyle = 'rgba(255,255,255,.35)'; c.beginPath(); c.moveTo(x, y + 180); c.lineTo(x + cw * 0.35, y + 70); c.lineTo(x + cw * 0.6, y + 140); c.lineTo(x + cw * 0.8, y + 95); c.lineTo(x + cw, y + 180); c.fill()
    c.fillStyle = '#23342b'; c.font = '700 20px Georgia, serif'; c.fillText(titles[i % 6], x, y + 206)
    c.fillStyle = '#56615a'; c.font = `15px ${SANS}`; c.fillText('Mostly flat, with a good', x, y + 236); c.fillText('place to stop halfway.', x, y + 258)
  }
}

const off: Draw = (c, w, h) => { c.fillStyle = '#101215'; c.fillRect(0, 0, w, h) }

const identify = (spec: MonitorSpec, number: number): Draw => (c, w, h) => {
  c.fillStyle = '#1f5fc4'; c.fillRect(0, 0, w, h)
  c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'
  const size = Math.min(w, h)
  c.font = `700 ${size * 0.5}px ${SANS}`
  c.fillText(String(number), w / 2, h * 0.4)
  const line = (text: string, px: number, y: number) => {
    c.font = `600 ${px}px ${SANS}`
    const k = Math.min(1, (w * 0.9) / c.measureText(text).width)
    c.font = `600 ${px * k}px ${SANS}`
    c.fillText(text, w / 2, y)
  }
  line(spec.name, size * 0.08, h * 0.4 + size * 0.34)
  line(`${spec.resolution[0]} × ${spec.resolution[1]}`, size * 0.08, h * 0.4 + size * 0.45)
}

/** What makes one screen picture different from another. Screens with the same key share a texture. */
export const contentKey = (spec: MonitorSpec, orientation: Orientation, content: string, number: number) =>
  content === 'off' ? 'off' : `${spec.id}|${orientation}|${content}${content === 'identify' ? `|${number}` : ''}`

/** Draws a screen so that it looks upright once the monitor is turned to its orientation. */
export function drawContent(spec: MonitorSpec, orientation: Orientation, content: string, number: number, maxPixels = Infinity): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  if (content === 'off') { canvas.width = canvas.height = 4; off(canvas.getContext('2d')!, 4, 4); return canvas }
  const w = spec.activeWidthMm * PX_PER_MM, h = spec.activeHeightMm * PX_PER_MM
  // Pictures need fewer pixels than small text.
  const limit = Math.min(maxPixels, content.startsWith('wallpaper') || content === 'identify' ? 2048 : MAX_TEXTURE)
  const k = Math.min(1, limit / Math.max(w, h))
  canvas.width = Math.round(w * k)
  canvas.height = Math.round(h * k)
  const c = canvas.getContext('2d')!
  c.scale(canvas.width / w, canvas.height / h)
  c.translate(w / 2, h / 2)
  c.rotate((-orientation * Math.PI) / 180)
  const [vw, vh] = isPortrait(orientation) ? [h, w] : [w, h]
  c.translate(-vw / 2, -vh / 2)
  const draw = content.startsWith('wallpaper') ? wallpaper(content) : content === 'identify' ? identify(spec, number) : { code, spreadsheet, web }[content] ?? off
  draw(c, vw, vh)
  return canvas
}
