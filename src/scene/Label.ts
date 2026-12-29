import * as THREE from 'three'

const FONT = 13
const SCALE = 3

/** Text that faces the camera and keeps one size on screen. */
export class Label {
  readonly sprite: THREE.Sprite
  private texture: THREE.CanvasTexture
  private width: number
  private height = FONT + 10

  constructor(text: string, color = '#1d2126') {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')!
    const font = `600 ${FONT}px system-ui, -apple-system, 'Segoe UI', sans-serif`
    ctx.font = font
    this.width = Math.ceil(ctx.measureText(text).width) + 14
    canvas.width = this.width * SCALE
    canvas.height = this.height * SCALE
    ctx.scale(SCALE, SCALE)
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.roundRect(0, 0, this.width, this.height, 5)
    ctx.fill()
    ctx.font = font
    ctx.fillStyle = '#fff'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, 7, this.height / 2 + 0.5)
    this.texture = new THREE.CanvasTexture(canvas)
    this.texture.colorSpace = THREE.SRGBColorSpace
    this.sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture, depthTest: false, transparent: true, toneMapped: false }))
    this.sprite.renderOrder = 21
  }

  resize(mmPerPixel: number) { this.sprite.scale.set(this.width * mmPerPixel, this.height * mmPerPixel, 1) }
  dispose() { this.texture.dispose(); this.sprite.material.dispose() }
}

/** Lines with labels, rebuilt whenever what they show changes. */
export class Annotations {
  readonly group = new THREE.Group()
  private labels: Label[] = []
  private geometry: THREE.BufferGeometry | null = null
  private points: THREE.Vector3[] = []
  private material: THREE.LineBasicMaterial

  constructor(private color: string) {
    this.material = new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, toneMapped: false })
  }

  clear() {
    this.group.clear()
    this.labels.forEach((l) => l.dispose())
    this.geometry?.dispose()
    this.labels = []
    this.points = []
    this.geometry = null
  }

  /** `tick` draws end marks in that direction. */
  add(from: THREE.Vector3Like, to: THREE.Vector3Like, text: string, tick?: THREE.Vector3) {
    const a = new THREE.Vector3().copy(from), b = new THREE.Vector3().copy(to)
    this.points.push(a, b)
    if (tick) for (const p of [a, b]) this.points.push(p.clone().sub(tick), p.clone().add(tick))
    const label = new Label(text, this.color)
    label.sprite.position.lerpVectors(a, b, 0.5)
    this.labels.push(label)
    this.group.add(label.sprite)
  }

  finish() {
    this.geometry = new THREE.BufferGeometry().setFromPoints(this.points)
    const lines = new THREE.LineSegments(this.geometry, this.material)
    lines.renderOrder = 20
    this.group.add(lines)
  }

  resize(mmPerPixel: (at: THREE.Vector3) => number) { this.labels.forEach((l) => l.resize(mmPerPixel(l.sprite.position))) }
  dispose() { this.clear(); this.material.dispose() }
}
