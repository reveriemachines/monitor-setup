import * as THREE from 'three'
import { DESK } from '../core/limits'
import type { TopId } from '../core/tops'
import { clouds, seeded, type Paint } from './room'

/** The picture covers the largest desk, so a pattern keeps its real size when the desk is resized. */
const W = 2048, H = Math.round((W * DESK.maxDepth) / DESK.maxWidth)

/** Boards glued side by side, with grain along the width of the desk. */
const wood = (hue: number, saturation: number, light: number, grain: string, strength: number): Paint => (c, w, h, random) => {
  const boards = 7, bh = h / boards
  for (let i = 0; i < boards; i++) {
    c.save()
    c.beginPath()
    c.rect(0, i * bh, w, bh)
    c.clip()
    c.fillStyle = `hsl(${hue + random() * 3},${saturation}%,${light + random() * 5 - 2.5}%)`
    c.fillRect(0, i * bh, w, bh)
    c.strokeStyle = grain
    // Every line in a board bends the same way, a little more toward its middle.
    const bend = 5 + random() * 9, wave = 500 + random() * 700, phase = random() * 7
    for (let k = 0; k < 46; k++) {
      const at = random(), y = (i + at) * bh, much = bend * Math.sin(at * Math.PI)
      c.globalAlpha = strength * (0.25 + random() * 0.75)
      c.lineWidth = 0.6 + random() * 1.8
      c.beginPath()
      for (let x = 0; x <= w; x += 32) c.lineTo(x, y + much * Math.sin(x / wave * 6.28 + phase) + Math.sin(x / 90 + k) * 0.7)
      c.stroke()
    }
    c.restore()
    c.fillStyle = 'rgba(40,20,8,.16)'
    c.fillRect(0, i * bh, w, 1)
  }
}

const plain = (color: string): Paint => (c, w, h) => { c.fillStyle = color; c.fillRect(0, 0, w, h) }

const marble: Paint = (c, w, h, random) => {
  clouds(c, w, h, 226, random, 0.5)
  c.lineJoin = 'round'
  for (let i = 0; i < 26; i++) {
    let x = random() * w * 1.3 - w * 0.25, y = -20, turn = 0
    const main = i < 8, points: [number, number][] = [[x, y]]
    while (y < h + 20) {
      turn = turn * 0.8 + (random() - 0.5) * 26
      x += 14 + turn
      y += 9 + random() * 12
      points.push([x, y])
    }
    // Wide and faint first, then a fine line on top.
    for (const [width, alpha] of main ? [[16, 0.05], [7, 0.09], [1.8, 0.32]] : [[1, 0.13]]) {
      c.strokeStyle = `rgba(92,94,102,${alpha})`
      c.lineWidth = width
      c.beginPath()
      points.forEach((p) => c.lineTo(...p))
      c.stroke()
    }
  }
}

const TOP: Record<TopId, { paint: Paint; roughness: number }> = {
  oak: { paint: wood(33, 41, 66, '#7a5228', 0.2), roughness: 0.75 },
  walnut: { paint: wood(21, 33, 34, '#24120a', 0.36), roughness: 0.65 },
  white: { paint: plain('#dddcd9'), roughness: 0.6 },
  black: { paint: plain('#2a2b2e'), roughness: 0.6 },
  marble: { paint: marble, roughness: 0.35 },
  concrete: { paint: (c, w, h, random) => clouds(c, w, h, 168, random, 0.55), roughness: 0.85 },
}

export function topMaterial(id: TopId) {
  const { paint, roughness } = TOP[id]
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  paint(canvas.getContext('2d')!, W, H, seeded(31))
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  const material = new THREE.MeshStandardMaterial({ map, roughness })
  material.addEventListener('dispose', () => map.dispose())
  return material
}

/** A slab with its top at zero. The pattern runs over the edges, as on a solid piece. */
export function topGeometry(width: number, thickness: number, depth: number) {
  const g = new THREE.BoxGeometry(width, thickness, depth).translate(0, -thickness / 2, 0)
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv
  for (let i = 0; i < p.count; i++) {
    const down = p.getY(i)
    uv.setXY(i, 0.5 + (p.getX(i) + down * n.getX(i)) / DESK.maxWidth, 0.5 - (p.getZ(i) + down * n.getZ(i)) / DESK.maxDepth)
  }
  return g
}
