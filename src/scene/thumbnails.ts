import * as THREE from 'three'
import { DEFAULT_CONTENT } from '../core/content'
import { calculatedSize } from '../core/catalog'
import type { MonitorSpec } from '../core/types'
import { drawContent } from './content'
import { MonitorView } from './MonitorView'

const WIDTH = 192, HEIGHT = 144
const DIRECTION = new THREE.Vector3(-0.5, 0.2, 1).normalize()
const IDLE_MS = 3000

/** One small renderer for all pictures, let go when no more are needed. */
class Studio {
  private renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  private scene = new THREE.Scene()
  private camera = new THREE.OrthographicCamera()

  constructor() {
    this.renderer.setPixelRatio(1)
    this.renderer.setSize(WIDTH, HEIGHT, false)
    const key = new THREE.DirectionalLight('#ffffff', 2.4)
    key.position.set(-1, 1.6, 1.4)
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#c4c8ce', 2.6), key)
  }

  picture(spec: MonitorSpec): string {
    const view = new MonitorView(0, spec), s = spec.stand
    const y = s ? (s.minTopMm + s.maxTopMm) / 2 - calculatedSize(spec).height / 2 : 400
    view.update({ uid: 0, catalogId: spec.id, mode: s ? 'stand' : 'mount', x: 0, y, z: 0, angle: 0, tilt: 0, orientation: 0, content: DEFAULT_CONTENT })
    const texture = new THREE.CanvasTexture(drawContent(spec, 0, DEFAULT_CONTENT, 1, 512))
    texture.colorSpace = THREE.SRGBColorSpace
    view.setPicture(texture)
    this.scene.add(view.group)
    try {
      this.frame(view)
      this.renderer.render(this.scene, this.camera)
      return this.renderer.domElement.toDataURL('image/png')
    } finally {
      view.dispose()
      texture.dispose()
    }
  }

  /** Fits the camera to every visible corner of the monitor. */
  private frame(view: MonitorView) {
    const c = this.camera
    c.position.copy(DIRECTION).multiplyScalar(4000)
    c.lookAt(0, 0, 0)
    c.updateMatrixWorld()
    view.group.updateMatrixWorld(true)
    const box = new THREE.Box3(), p = new THREE.Vector3()
    for (const mesh of view.pickable) {
      if (!mesh.visible || !mesh.parent?.visible) continue
      const at = mesh.geometry.getAttribute('position')
      for (let i = 0; i < at.count; i++) box.expandByPoint(p.fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld).applyMatrix4(c.matrixWorldInverse))
    }
    const mid = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3())
    const half = (Math.max(size.x / WIDTH, size.y / HEIGHT) * 1.05) / 2
    Object.assign(c, { left: mid.x - half * WIDTH, right: mid.x + half * WIDTH, top: mid.y + half * HEIGHT, bottom: mid.y - half * HEIGHT, near: 1, far: 9000 })
    c.updateProjectionMatrix()
  }

  dispose() { this.renderer.dispose(); this.renderer.forceContextLoss() }
}

const done = new Map<MonitorSpec, string>()
const waiting = new Map<MonitorSpec, Set<(url: string) => void>>()
let studio: Studio | null = null
let unavailable = false
let timer = 0
let closing = 0

/** One picture per turn, so the page stays responsive while the list fills in. */
function next() {
  timer = 0
  const [entry] = waiting
  if (!entry || unavailable) return
  const [spec, listeners] = entry
  waiting.delete(spec)
  try {
    studio ??= new Studio()
    const url = studio.picture(spec)
    done.set(spec, url)
    listeners.forEach((fn) => fn(url))
  } catch (error) {
    // Without 3D graphics the list keeps its flat drawings.
    console.warn('Monitor pictures are unavailable.', error)
    unavailable = true
    waiting.clear()
    return
  }
  clearTimeout(closing)
  if (waiting.size) timer = window.setTimeout(next, 16)
  else closing = window.setTimeout(() => { studio?.dispose(); studio = null }, IDLE_MS)
}

export const readyThumbnail = (spec: MonitorSpec) => done.get(spec) ?? null

/** Asks for a picture of a monitor, drawn from its 3D model. Returns a function that cancels. */
export function requestThumbnail(spec: MonitorSpec, listener: (url: string) => void): () => void {
  const ready = done.get(spec)
  if (ready) { listener(ready); return () => {} }
  if (unavailable) return () => {}
  const listeners = waiting.get(spec) ?? new Set()
  waiting.set(spec, listeners.add(listener))
  timer ||= window.setTimeout(next, 16)
  return () => {
    listeners.delete(listener)
    if (!listeners.size && waiting.get(spec) === listeners) waiting.delete(spec)
  }
}
