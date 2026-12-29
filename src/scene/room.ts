import * as THREE from 'three'
import type { RoomId } from '../core/rooms'

/** Every room is 5.4 × 4.6 m with a 2.8 m ceiling. The desk top is 730 mm above the floor. */
export const ROOM = { width: 5400, depth: 4600, height: 2800, floorY: -730, backZ: -800 }
const { width: W, depth: D, height: H, floorY: FLOOR, backZ: BACK } = ROOM
const MID_Z = BACK + D / 2, MID_Y = FLOOR + H / 2
/** Window opening on the left wall: center along z, center height, width and height. */
const WINDOW = { z: 260, y: FLOOR + 1500, w: 1900, h: 1500 }

export type Paint = (c: CanvasRenderingContext2D, w: number, h: number, random: () => number) => void

/** Repeatable random numbers, so a room looks the same every time. */
export function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Darkens a surface toward its edges, where less light reaches. */
const corners = (c: CanvasRenderingContext2D, w: number, h: number, strength: number) => {
  for (const [x0, y0, x1, y1] of [[0, 0, w * 0.16, 0], [w, 0, w * 0.84, 0], [0, 0, 0, h * 0.2], [0, h, 0, h * 0.8]]) {
    const g = c.createLinearGradient(x0, y0, x1, y1)
    g.addColorStop(0, `rgba(20,18,16,${strength})`)
    g.addColorStop(1, 'rgba(20,18,16,0)')
    c.fillStyle = g
    c.fillRect(0, 0, w, h)
  }
}

const plaster = (color: string, shade: number): Paint => (c, w, h) => {
  c.fillStyle = color
  c.fillRect(0, 0, w, h)
  corners(c, w, h, shade)
}

/** Soft gray clouds, worked out per pixel. Hundreds of faint canvas gradients would leave a visible line pattern. */
export function clouds(c: CanvasRenderingContext2D, w: number, h: number, base: number, random: () => number, contrast = 1) {
  const layers = [[210, 16], [90, 9], [34, 4]].map(([cell, strength]) => {
    const nx = Math.ceil(w / cell) + 2
    return { cell, strength: strength * contrast, nx, grid: Array.from({ length: nx * (Math.ceil(h / cell) + 2) }, () => random() * 2 - 1) }
  })
  const smooth = (t: number) => t * t * (3 - 2 * t)
  const image = c.createImageData(w, h)
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    let v = base + random() * 5 - 2.5
    for (const { cell, strength, nx, grid } of layers) {
      const gx = Math.floor(x / cell), gy = Math.floor(y / cell), k = gy * nx + gx
      const u = smooth(x / cell - gx), t = smooth(y / cell - gy)
      v += strength * ((grid[k] * (1 - u) + grid[k + 1] * u) * (1 - t) + (grid[k + nx] * (1 - u) + grid[k + nx + 1] * u) * t)
    }
    image.data.set([v, v - 1, v - 4, 255], i)
  }
  c.putImageData(image, 0, 0)
}

/** Cast concrete in one continuous slab: soft clouds and fine specks. */
const concrete = (base: number): Paint => (c, w, h, random) => {
  clouds(c, w, h, base, random)
  for (let i = 0; i < 1500; i++) {
    c.fillStyle = `rgba(40,40,40,${0.05 + random() * 0.16})`
    const r = 0.4 + random() * 1.1
    c.fillRect(random() * w, random() * h, r, r)
  }
  corners(c, w, h, 0.18)
}

/** Floorboards running away from the viewer. */
const boards = (hue: number, saturation: number, light: number): Paint => (c, w, h, random) => {
  const n = 28, bw = w / n
  for (let i = 0; i < n; i++) {
    let y = -random() * h * 0.4
    while (y < h) {
      const length = h * (0.35 + random() * 0.25)
      c.fillStyle = `hsl(${hue + random() * 4},${saturation}%,${light + random() * 7 - 3.5}%)`
      c.fillRect(i * bw, y, bw, length)
      for (let k = 0; k < 7; k++) {
        c.fillStyle = `rgba(60,35,15,${0.03 + random() * 0.05})`
        c.fillRect((i + random()) * bw, y, 0.6 + random(), length)
      }
      c.fillStyle = 'rgba(40,25,12,.35)'
      c.fillRect(i * bw, y, bw, 1)
      y += length
    }
    c.fillRect(i * bw, 0, 1, h)
  }
  corners(c, w, h, 0.16)
}

const LIGHTS: Record<RoomId, { sky: string; ground: string; fill: number; sun: string; strength: number; from: [number, number, number] }> = {
  window: { sky: '#ffffff', ground: '#dcdad6', fill: 2.5, sun: '#fffaf2', strength: 1.9, from: [-1900, 2100, 1500] },
  concrete: { sky: '#ffffff', ground: '#cdc6bd', fill: 2.7, sun: '#fff4e4', strength: 1.6, from: [-500, 2600, 1300] },
  slats: { sky: '#fff6ea', ground: '#a08f7e', fill: 1.75, sun: '#ffeed8', strength: 1.9, from: [-900, 2500, 1700] },
}

/** A room around the desk, for looks only. Each wall shows only from inside, so the camera can move past it. */
export class Room {
  readonly group = new THREE.Group()
  private owned: { dispose(): void }[] = []
  private own = <T extends { dispose(): void }>(v: T) => { this.owned.push(v); return v }

  constructor(readonly id: RoomId) {
    if (id === 'window') this.white()
    else if (id === 'concrete') this.basement()
    else this.slatted()
  }

  light(fill: THREE.HemisphereLight, sun: THREE.DirectionalLight) {
    const l = LIGHTS[this.id]
    fill.color.set(l.sky)
    fill.groundColor.set(l.ground)
    fill.intensity = l.fill
    sun.color.set(l.sun)
    sun.intensity = l.strength
    sun.position.set(...l.from)
  }

  dispose() { this.group.removeFromParent(); this.owned.forEach((o) => o.dispose()) }

  private texture(paint: Paint, w: number, h: number, seed: number) {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    paint(canvas.getContext('2d')!, w, h, seeded(seed))
    const t = this.own(new THREE.CanvasTexture(canvas))
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 8
    return t
  }

  private matte(paint: Paint, w: number, h: number, seed: number) {
    return this.own(new THREE.MeshLambertMaterial({ map: this.texture(paint, w, h, seed) }))
  }

  private add(geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, shadow = true) {
    const mesh = new THREE.Mesh(this.own(geometry), material)
    mesh.position.set(x, y, z)
    mesh.receiveShadow = shadow
    this.group.add(mesh)
    return mesh
  }

  private box(w: number, h: number, d: number, material: THREE.Material, x: number, y: number, z: number) {
    return this.add(new THREE.BoxGeometry(w, h, d), material, x, y, z)
  }

  private shell(m: { back: THREE.Material; left: THREE.Material; right: THREE.Material; floor: THREE.Material; ceiling: THREE.Material }) {
    this.add(new THREE.PlaneGeometry(W, H), m.back, 0, MID_Y, BACK)
    this.add(new THREE.PlaneGeometry(D, H), m.left, -W / 2, MID_Y, MID_Z).rotation.y = Math.PI / 2
    this.add(new THREE.PlaneGeometry(D, H), m.right, W / 2, MID_Y, MID_Z).rotation.y = -Math.PI / 2
    this.add(new THREE.PlaneGeometry(W, D), m.floor, 0, FLOOR, MID_Z).rotation.x = -Math.PI / 2
    this.add(new THREE.PlaneGeometry(W, D), m.ceiling, 0, FLOOR + H, MID_Z, false).rotation.x = Math.PI / 2
  }

  private skirting(color: string, back = true) {
    const m = this.own(new THREE.MeshLambertMaterial({ color }))
    if (back) this.box(W, 90, 14, m, 0, FLOOR + 45, BACK + 7)
    for (const side of [-1, 1]) this.box(14, 90, D, m, side * (W / 2 - 7), FLOOR + 45, MID_Z)
  }

  /** A soft-edged patch of light, added on top of what is behind it. */
  private glow(w: number, h: number, color: string, opacity: number, vertical: boolean) {
    const map = this.texture((c, cw, ch) => {
      const g = c.createLinearGradient(0, 0, vertical ? 0 : cw, vertical ? ch : 0)
      g.addColorStop(0, color)
      g.addColorStop(1, '#000')
      c.fillStyle = g
      c.fillRect(0, 0, cw, ch)
    }, 64, 64, 1)
    const material = this.own(new THREE.MeshBasicMaterial({ map, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }))
    return new THREE.Mesh(this.own(new THREE.PlaneGeometry(w, h)), material)
  }

  /** A light strip where the back wall meets the ceiling, with its glow down the wall. */
  private cove(color: string, opacity: number, z: number) {
    this.add(new THREE.BoxGeometry(W - 200, 14, 22), this.own(new THREE.MeshBasicMaterial({ color })), 0, FLOOR + H - 12, z + 60, false)
    const glow = this.glow(W, 1300, color, opacity, true)
    glow.position.set(0, FLOOR + H - 650, z + 3)
    this.group.add(glow)
  }

  private white() {
    const wall = this.matte(plaster('#fafaf9', 0.07), 512, 256, 1)
    this.shell({
      back: wall, left: wall, right: wall,
      floor: this.matte(boards(33, 38, 66), 1024, 1024, 2),
      ceiling: this.own(new THREE.MeshLambertMaterial({ color: '#fbfaf8' })),
    })
    this.skirting('#ffffff')

    // The window: a bright view with a frame around it, set on the left wall.
    const x = -W / 2, { z, y, w, h } = WINDOW
    const view = this.own(new THREE.MeshBasicMaterial({
      toneMapped: false,
      map: this.texture((c, cw, ch, random) => {
        const sky = c.createLinearGradient(0, 0, 0, ch)
        sky.addColorStop(0, '#a9cdec')
        sky.addColorStop(0.62, '#e4f0f8')
        c.fillStyle = sky
        c.fillRect(0, 0, cw, ch)
        // Soft treetops, far enough away to blur.
        c.filter = 'blur(7px)'
        for (const [top, color] of [[0.68, '#b5cbb0'], [0.8, '#93b38c']] as const)
          for (let i = 0; i < 26; i++) {
            c.fillStyle = color
            c.beginPath()
            c.arc((i / 25) * cw, ch * (top + 0.12 + random() * 0.05), 26 + random() * 30, 0, 7)
            c.fill()
            c.fillRect(0, ch * (top + 0.15), cw, ch)
          }
      }, 512, 400, 3),
    }))
    this.add(new THREE.PlaneGeometry(w, h), view, x + 2, y, z, false).rotation.y = Math.PI / 2
    const frame = this.own(new THREE.MeshLambertMaterial({ color: '#ffffff' }))
    const bar = (len: number, wide: number, dy: number, dz: number, upright: boolean, out = 50) =>
      this.box(out, upright ? len : wide, upright ? wide : len, frame, x + out / 2, y + dy, z + dz)
    bar(w + 140, 70, h / 2, 0, false)
    bar(w + 140, 70, -h / 2, 0, false)
    bar(h, 70, 0, -w / 2, true)
    bar(h, 70, 0, w / 2, true)
    bar(h, 44, 0, 0, true, 36)
    bar(w, 32, h * 0.18, 0, false, 32)
    bar(w + 240, 32, -h / 2 - 50, 0, false, 150)

    // Daylight on the floor, in the shape of the panes.
    const patch = this.own(new THREE.MeshBasicMaterial({ color: '#fff0d2', transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false }))
    for (const side of [-1, 1]) {
      const near = z + side * w / 4, half = w / 4 - 40
      const shape = new THREE.Shape([[250, near - half], [250, near + half], [1500, near + half - 700], [1500, near - half - 700]].map(([a, b]) => new THREE.Vector2(a, -b)))
      this.add(new THREE.ShapeGeometry(shape), patch, x, FLOOR + 2, 0, false).rotation.x = -Math.PI / 2
    }
  }

  private basement() {
    this.shell({
      back: this.matte(concrete(216), 1024, 531, 11),
      left: this.matte(concrete(211), 872, 531, 12),
      right: this.matte(concrete(211), 872, 531, 13),
      floor: this.matte(boards(30, 21, 51), 1024, 1024, 14),
      ceiling: this.matte(concrete(206), 512, 436, 15),
    })
    this.cove('#ffdca8', 0.2, BACK)
    // Two recessed light lines in the ceiling.
    const lamp = this.own(new THREE.MeshBasicMaterial({ color: '#fff1da' }))
    for (const side of [-1, 1]) this.box(40, 6, D * 0.7, lamp, side * 1500, FLOOR + H - 3, MID_Z)
  }

  private slatted() {
    const side = this.matte(plaster('#d9d3ca', 0.16), 512, 256, 21)
    this.shell({
      back: this.own(new THREE.MeshLambertMaterial({ color: '#1c1917' })),
      left: side, right: side,
      floor: this.matte(boards(26, 14, 40), 1024, 1024, 22),
      ceiling: this.own(new THREE.MeshLambertMaterial({ color: '#efebe5' })),
    })
    this.skirting('#cfc8be', false)

    // Slats 40 mm wide with 20 mm gaps, standing 22 mm off a dark backing.
    const pitch = 60, count = W / pitch, random = seeded(23)
    const wood = this.matte((c, w, h, r) => {
      c.fillStyle = '#fff'
      c.fillRect(0, 0, w, h)
      for (let i = 0; i < 60; i++) {
        c.fillStyle = `rgba(70,40,15,${0.04 + r() * 0.12})`
        c.fillRect(r() * w, 0, 0.5 + r() * 1.5, h)
      }
    }, 64, 256, 24)
    const slats = this.own(new THREE.InstancedMesh(this.own(new THREE.BoxGeometry(40, H, 22)), wood, count))
    const color = new THREE.Color(), at = new THREE.Matrix4()
    for (let i = 0; i < count; i++) {
      slats.setMatrixAt(i, at.makeTranslation(-W / 2 + pitch * (i + 0.5), MID_Y, BACK + 11))
      slats.setColorAt(i, color.setHSL(0.075 + random() * 0.012, 0.42 + random() * 0.08, 0.44 + random() * 0.1))
    }
    slats.receiveShadow = true
    this.group.add(slats)
    this.cove('#ffd09a', 0.34, BACK + 22)
  }
}
