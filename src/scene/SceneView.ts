import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { bodyBounds, findMonitor, specOf, viewedSize } from '../core/geometry'
import { formatLength, type Unit } from '../core/measure'
import { layoutBounds } from '../core/placement'
import type { MonitorState, Vec3 } from '../core/types'
import type { AppState, Store } from '../state/store'
import { armPose } from '../core/arm'
import { partnerOf } from '../core/placement'
import { ArmView } from './ArmView'
import { contentKey, drawContent } from './content'
import { Annotations } from './Label'
import { MonitorView } from './MonitorView'
import { topGeometry, topMaterial } from './deskTop'
import { Room, ROOM } from './room'

const RAD = Math.PI / 180
export const PRESETS = ['Perspective', 'Front', 'Top', 'Seated', 'Fit'] as const
export type Preset = (typeof PRESETS)[number]

const CLICK_PX = 4
const MAX_AZIMUTH = 70 * RAD
const MIN_POLAR = 5 * RAD // 85° above the desk
const MAX_POLAR = 90 * RAD
const HANDLE_RADIUS = 150
const DESK_THICKNESS = 26
const FLOOR_Y = ROOM.floorY
const EXPORT_WIDTH = 2560
const SELECTED = '#1f6feb'
const OVERLAP = '#d9480f'
const LENS = 35
/** Closer to what someone sees from a chair, where the usual lens would show only part of one screen. */
const SEATED_LENS = 65

type Drag =
  | { kind: 'move'; uid: number; start: MonitorState; plane: THREE.Plane; from: THREE.Vector3; vertical: boolean }
  | { kind: 'angle'; uid: number; start: number; center: THREE.Vector3; plane: THREE.Plane | null; from: number; pxPerRadius: number }

/** Draws the layout and turns pointer input into store changes. Draws a frame only when something changes. */
export class SceneView {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(LENS, 1, 20, 20000)
  private controls: OrbitControls
  private monitors = new Map<number, MonitorView>()
  private arms = new Map<number, ArmView>()
  private desk = new THREE.Group()
  private deskTop = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>()
  private legs: THREE.Mesh[] = []
  private fill = new THREE.HemisphereLight()
  private sun = new THREE.DirectionalLight()
  private room: Room | null = null
  private handle = new THREE.Group()
  private knob: THREE.Mesh
  private raycaster = new THREE.Raycaster()
  private frame = 0
  private tween: { t0: number; from: [THREE.Vector3, THREE.Vector3]; to: [THREE.Vector3, THREE.Vector3]; lens: [number, number] } | null = null
  private pointer: { id: number; x: number; y: number; moved: boolean; hit: number | null; drag: Drag | null } | null = null
  private lastGoodView: { position: THREE.Vector3; target: THREE.Vector3 } | null = null
  private drawn: AppState | null = null
  private textures = new Map<string, THREE.Texture>()
  private guides = new Annotations('#a3157f')
  private dimensions = new Annotations('#1d2126')
  private cleanup: (() => void)[] = []
  /** Counts frames, to check that drawing stops when nothing changes. */
  frames = 0

  /** `host` holds the picture. `clear` is the part of it that no panel covers: views are framed there, and it is what gets exported. */
  constructor(private host: HTMLElement, private store: Store, private clear: HTMLElement = host) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio))
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    const canvas = this.renderer.domElement
    host.append(canvas)

    this.scene.background = new THREE.Color('#dfe3e8')
    // Each room sets the light's color, strength and direction.
    const { sun } = this
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    Object.assign(sun.shadow.camera, { left: -2600, right: 2600, top: 2000, bottom: -2000, near: 100, far: 6000 })
    sun.shadow.normalBias = 3
    sun.shadow.radius = 4
    this.scene.add(this.fill, sun)

    const steel = new THREE.MeshStandardMaterial({ color: '#4b4f56', roughness: 0.6 })
    const unitBox = new THREE.BoxGeometry(1, 1, 1)
    this.deskTop.castShadow = this.deskTop.receiveShadow = true
    this.legs = [0, 1, 2, 3].map(() => new THREE.Mesh(unitBox, steel))
    this.cleanup.push(() => { unitBox.dispose(); steel.dispose() })
    this.desk.add(this.deskTop, ...this.legs)
    this.scene.add(this.desk)

    const accent = new THREE.MeshBasicMaterial({ color: '#1f6feb', depthTest: false, transparent: true })
    const track = new THREE.BufferGeometry().setFromPoints(Array.from({ length: 61 }, (_, i) => {
      const a = (-90 + i * 3) * RAD
      return new THREE.Vector3(Math.sin(a) * HANDLE_RADIUS, 0, Math.cos(a) * HANDLE_RADIUS)
    }))
    this.knob = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), accent)
    const lineMaterial = new THREE.LineBasicMaterial({ color: '#1f6feb', depthTest: false, transparent: true, opacity: 0.8 })
    const arm = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, 1)]), lineMaterial)
    this.cleanup.push(() => {
      track.dispose()
      arm.geometry.dispose()
      this.knob.geometry.dispose()
      accent.dispose()
      lineMaterial.dispose()
    })
    arm.name = 'arm'
    this.handle.add(new THREE.Line(track, lineMaterial), arm, this.knob)
    this.handle.traverse((o) => (o.renderOrder = 10))
    this.handle.visible = false
    this.scene.add(this.handle)

    this.scene.add(this.guides.group, this.dimensions.group)
    const previous = store.toPx
    const project: Store['toPx'] = (a, b) => this.screenDistance(a, b)
    store.toPx = project
    this.cleanup.push(() => { if (store.toPx === project) store.toPx = previous })

    // Listen before OrbitControls does, so a monitor drag can switch the camera off first.
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void) => {
      canvas.addEventListener(type, fn)
      this.cleanup.push(() => canvas.removeEventListener(type, fn))
    }
    on('pointerdown', this.onDown)
    on('pointermove', this.onMove)
    on('pointerup', this.onUp)
    on('pointercancel', this.onUp)
    on('lostpointercapture', this.onUp)

    this.controls = new OrbitControls(this.camera, canvas)
    this.controls.minDistance = 250
    this.controls.maxDistance = 9000
    this.resetLimits()
    this.controls.addEventListener('start', () => {
      if (this.tween) this.setLens(this.tween.lens[1])
      this.tween = null
      this.resetLimits()
    })
    this.controls.addEventListener('change', () => { this.keepDeskInView(); this.invalidate() })

    const observer = new ResizeObserver(() => this.resize())
    observer.observe(host)
    observer.observe(clear)
    this.cleanup.push(() => observer.disconnect(), store.subscribe(() => this.sync()))
    this.resize()
    this.sync()
    this.setView('Perspective', false)
  }

  dispose() {
    cancelAnimationFrame(this.frame)
    this.cleanup.forEach((fn) => fn())
    this.controls.dispose()
    this.monitors.forEach((m) => m.dispose())
    this.arms.forEach((a) => a.dispose())
    this.textures.forEach((t) => t.dispose())
    this.room?.dispose()
    this.sun.shadow.dispose()
    this.deskTop.geometry.dispose()
    this.deskTop.material.dispose()
    this.guides.dispose()
    this.dimensions.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }

  /* ---------- Drawing ---------- */

  invalidate = () => { this.frame ||= requestAnimationFrame(this.draw) }

  private draw = (now: number) => {
    this.frame = 0
    if (this.tween) {
      const { t0, from, to, lens } = this.tween
      const t = Math.min(1, Math.max(0, now - t0) / 350)
      const k = t * t * (3 - 2 * t)
      this.camera.position.lerpVectors(from[0], to[0], k)
      this.controls.target.lerpVectors(from[1], to[1], k)
      this.setLens(lens[0] + (lens[1] - lens[0]) * k)
      this.camera.lookAt(this.controls.target)
      if (t === 1) { this.tween = null; this.controls.update() }
      this.invalidate()
    }
    this.render()
    this.frames++
  }

  private render() {
    const scale = (at: THREE.Vector3) => this.mmPerPixel(at)
    this.camera.updateMatrixWorld()
    this.guides.resize(scale)
    this.dimensions.resize(scale)
    if (this.handle.visible) this.knob.scale.setScalar(this.mmPerPixel(this.knob.getWorldPosition(new THREE.Vector3())) * 9)
    this.renderer.render(this.scene, this.camera)
  }

  private setLens(fov: number) {
    this.camera.fov = fov
    this.camera.updateProjectionMatrix()
  }

  private mmPerPixel(at: THREE.Vector3) {
    const depth = at.clone().sub(this.camera.position).dot(this.camera.getWorldDirection(new THREE.Vector3()))
    return (2 * Math.max(1, depth) * Math.tan((this.camera.fov * RAD) / 2)) / this.frameBox().h
  }

  private screenDistance(a: Vec3, b: Vec3) {
    this.camera.updateMatrixWorld()
    const p = new THREE.Vector3().copy(a).project(this.camera), q = new THREE.Vector3().copy(b).project(this.camera)
    return Math.hypot(((p.x - q.x) / 2) * this.host.clientWidth, ((p.y - q.y) / 2) * this.host.clientHeight)
  }

  /** A PNG of the current view. Selection, handles, guides and warnings are left out (IMG-2). */
  exportImage(): Promise<Blob> {
    const { w, h } = this.frameBox()
    const ratio = this.renderer.getPixelRatio()
    const handle = this.handle.visible
    const guides = this.guides.group.visible
    try {
      this.handle.visible = this.guides.group.visible = false
      this.monitors.forEach((m) => m.setOutline(null))
      this.renderer.setPixelRatio(1)
      this.camera.clearViewOffset()
      this.renderer.setSize(EXPORT_WIDTH, Math.round((EXPORT_WIDTH * h) / w), false)
      this.render()
      // toBlob snapshots the canvas synchronously, before encoding finishes.
      return new Promise<Blob>((resolve, reject) =>
        this.renderer.domElement.toBlob((b) => (b ? resolve(b) : reject(new Error('The image could not be created'))), 'image/png'))
    } finally {
      this.handle.visible = handle
      this.guides.group.visible = guides
      this.outlines()
      this.renderer.setPixelRatio(ratio)
      this.resize()
      this.render()
    }
  }

  /** The clear area in pixels, measured from the top left of the picture. */
  private frameBox() {
    const a = this.host.getBoundingClientRect(), b = this.clear.getBoundingClientRect()
    return { x: b.left - a.left, y: b.top - a.top, w: Math.max(1, b.width), h: Math.max(1, b.height) }
  }

  private resize() {
    const width = Math.max(1, this.host.clientWidth), height = Math.max(1, this.host.clientHeight)
    const { x, y, w, h } = this.frameBox()
    this.renderer.setSize(width, height)
    // The camera is set up for the clear area, then the picture is extended behind the panels.
    this.camera.setViewOffset(w, h, -x, -y, width, height)
    this.controls.panSpeed = height / h
    this.invalidate()
  }

  /** Whether a point shows inside the clear area. `edge` is 1 at its border. */
  private shows(point: THREE.Vector3, edge: number, { x, y, w, h } = this.frameBox()) {
    const p = point.clone().project(this.camera)
    const px = ((p.x + 1) / 2) * this.host.clientWidth - x, py = ((1 - p.y) / 2) * this.host.clientHeight - y
    return Math.abs((px / w) * 2 - 1) < edge && Math.abs((py / h) * 2 - 1) < edge && p.z < 1
  }

  /** Brings the scene in line with the store. */
  private sync() {
    const state = this.store.get(), before = this.drawn
    const { layout, selected } = state
    const same = (...keys: (keyof AppState)[]) => before !== null && keys.every((k) => before[k] === state[k])
    if (same('layout', 'selected', 'guides', 'dimensions', 'unit', 'viewOnly', 'room')) return
    this.drawn = state
    if (!same('room')) {
      this.room?.dispose()
      this.room = new Room(state.room)
      this.room.light(this.fill, this.sun)
      this.scene.add(this.room.group)
    }
    if (layout.desk.top !== before?.layout.desk.top) {
      this.deskTop.material.dispose()
      this.deskTop.material = topMaterial(layout.desk.top)
    }
    if (layout.desk !== before?.layout.desk) {
      const { width, depth } = layout.desk
      this.deskTop.geometry.dispose()
      this.deskTop.geometry = topGeometry(width, DESK_THICKNESS, depth)
      this.legs.forEach((leg, i) => {
        const h = -FLOOR_Y - DESK_THICKNESS
        leg.scale.set(45, h, 45)
        leg.position.set((i % 2 ? 1 : -1) * (width / 2 - 60), -DESK_THICKNESS - h / 2, (i < 2 ? 1 : -1) * (depth / 2 - 60))
      })
    }
    for (const [uid, view] of this.monitors) {
      const m = findMonitor(layout, uid)
      if (m && specOf(this.store.catalog, m) === view.spec) continue
      view.dispose()
      this.monitors.delete(uid)
    }
    for (const [uid, view] of this.arms) {
      const m = findMonitor(layout, uid)
      if (m?.arm && specOf(this.store.catalog, m) === view.spec) continue
      view.dispose()
      this.arms.delete(uid)
    }
    const used = new Set<string>()
    for (const [i, m] of layout.monitors.entries()) {
      let view = this.monitors.get(m.uid)
      if (!view) {
        view = new MonitorView(m.uid, specOf(this.store.catalog, m))
        this.monitors.set(m.uid, view)
        this.scene.add(view.group)
      }
      view.update(m)
      if (m.arm) {
        let arm = this.arms.get(m.uid)
        if (!arm) {
          arm = new ArmView(m.uid, view.spec, DESK_THICKNESS)
          this.arms.set(m.uid, arm)
          this.scene.add(arm.group)
        }
        const other = partnerOf(layout, m)
        arm.update(m, layout.desk, other ? armPose(specOf(this.store.catalog, other), other, layout.desk).post.y : null)
      }
      const key = contentKey(view.spec, m.orientation, m.content, i + 1)
      used.add(key)
      view.setPicture(this.texture(key, () => drawContent(view!.spec, m.orientation, m.content, i + 1)))
    }
    for (const [key, texture] of this.textures) {
      if (used.has(key)) continue
      texture.dispose()
      this.textures.delete(key)
    }
    if (!same('layout', 'selected')) this.outlines()
    if (!same('guides')) {
      this.guides.clear()
      state.guides.forEach((g) => this.guides.add(g.from, g.to, g.label))
      if (state.guides.length) this.guides.finish()
    }
    if (!same('layout', 'dimensions', 'unit')) {
      this.dimensions.clear()
      if (state.dimensions && layout.monitors.length) this.drawDimensions(state.unit)
    }

    const m = selected === null ? undefined : findMonitor(layout, selected)
    this.handle.visible = !!m && !state.viewOnly
    if (m) {
      const top = m.y + viewedSize(specOf(this.store.catalog, m), m.orientation).halfH + 35
      this.handle.position.set(m.x, top, m.z)
      const a = m.angle * RAD
      this.knob.position.set(Math.sin(a) * HANDLE_RADIUS, 0, Math.cos(a) * HANDLE_RADIUS)
      const arm = this.handle.getObjectByName('arm')!
      arm.rotation.y = a
      arm.scale.z = HANDLE_RADIUS
    }
    this.invalidate()
  }

  private texture(key: string, draw: () => HTMLCanvasElement) {
    let t = this.textures.get(key)
    if (!t) {
      t = new THREE.CanvasTexture(draw())
      t.colorSpace = THREE.SRGBColorSpace
      t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy())
      this.textures.set(key, t)
    }
    return t
  }

  private outlines() {
    const { selected } = this.store.get()
    const overlapping = new Set(this.store.derived().warnings.flatMap((w) => (w.kind === 'overlap' ? [w.a, w.b] : [])))
    for (const [uid, view] of this.monitors) view.setOutline(overlapping.has(uid) ? OVERLAP : uid === selected ? SELECTED : null)
  }

  private drawDimensions(unit: Unit) {
    const { measurements: m } = this.store.derived()
    const b = layoutBounds(this.store.catalog, this.store.get().layout)!
    const z = b.maxZ, up = new THREE.Vector3(0, 18, 0), across = new THREE.Vector3(18, 0, 0)
    const top = b.maxY + 110, side = b.maxX + 90
    this.dimensions.add({ x: b.minX, y: top, z }, { x: b.maxX, y: top, z }, `Width ${formatLength(m.width, unit)}`, up)
    this.dimensions.add({ x: side, y: 0, z }, { x: side, y: b.maxY, z }, `Height ${formatLength(m.height, unit)}`, across)
    for (const g of m.gaps) {
      const text = g.overlapping ? 'Overlapping' : `Gap ${formatLength(g.body, unit)}`
      this.dimensions.add(g.from, g.to, text, g.kind === 'side' ? up : across)
    }
    this.dimensions.finish()
  }

  /* ---------- Camera ---------- */

  /** Moves the camera only if some part of these monitors is out of view. */
  reveal(uids: number[]) {
    const { layout } = this.store.get()
    const points = uids.flatMap((uid) => {
      const m = findMonitor(layout, uid)
      if (!m) return []
      const b = bodyBounds(specOf(this.store.catalog, m), m)
      return [b.minX, b.maxX].flatMap((x) => [b.minY, b.maxY].flatMap((y) => [b.minZ, b.maxZ].map((z) => new THREE.Vector3(x, y, z))))
    })
    this.camera.updateMatrixWorld()
    const box = this.frameBox()
    const visible = points.every((p) => this.shows(p, 0.97, box))
    if (visible || !points.length) return
    const dir = this.camera.position.clone().sub(this.controls.target).normalize()
    const target = new THREE.Box3().setFromPoints(points).getCenter(new THREE.Vector3())
    this.moveCamera(target.clone().addScaledVector(dir, this.distanceToFit(points, target, dir) * 1.15), target, LENS, true)
  }

  /** Keyboard camera control, in degrees, a zoom factor and screen pixels. */
  nudge(by: { azimuth?: number; elevation?: number; zoom?: number; panX?: number; panY?: number }) {
    if (this.tween) return
    this.resetLimits()
    const { target } = this.controls
    const s = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(target))
    s.theta = Math.min(MAX_AZIMUTH, Math.max(-MAX_AZIMUTH, s.theta + (by.azimuth ?? 0) * RAD))
    s.phi = Math.min(MAX_POLAR, Math.max(MIN_POLAR, s.phi - (by.elevation ?? 0) * RAD))
    s.radius = Math.min(this.controls.maxDistance, Math.max(this.controls.minDistance, s.radius * (by.zoom ?? 1)))
    const mm = this.mmPerPixel(target)
    target.addScaledVector(new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 0), (by.panX ?? 0) * mm)
    target.addScaledVector(new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 1), (by.panY ?? 0) * mm)
    this.camera.position.setFromSpherical(s).add(target)
    this.controls.update()
    this.invalidate()
  }

  private resetLimits() {
    this.controls.minAzimuthAngle = -MAX_AZIMUTH
    this.controls.maxAzimuthAngle = MAX_AZIMUTH
    this.controls.minPolarAngle = MIN_POLAR
    this.controls.maxPolarAngle = MAX_POLAR
  }

  /** Panning stops where the desk would leave the view. */
  private keepDeskInView() {
    const { width, depth } = this.store.get().layout.desk
    this.camera.updateMatrixWorld()
    const box = this.frameBox()
    let visible = false
    for (let i = 0; i <= 8 && !visible; i++)
      for (let j = 0; j <= 4 && !visible; j++) {
        visible = this.shows(new THREE.Vector3((i / 8 - 0.5) * width, 0, (j / 4 - 0.5) * depth), 0.95, box)
      }
    const { target } = this.controls
    if (visible) {
      this.lastGoodView = { position: this.camera.position.clone(), target: target.clone() }
      return
    }
    // Only a pan moves the target. Orbiting and zooming keep it, and stay free.
    if (this.lastGoodView && !this.tween && this.lastGoodView.target.distanceTo(target) > 0.01) {
      const back = this.lastGoodView.target.clone().sub(target)
      target.add(back)
      this.camera.position.add(back)
      this.camera.updateMatrixWorld()
    }
  }

  setView(preset: Preset, animate = true) {
    const { layout, dimensions } = this.store.get()
    const bounds = layoutBounds(this.store.catalog, layout)
    const w = layout.desk.width / 2, d = layout.desk.depth / 2
    const points: THREE.Vector3[] = []
    const addBox = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => {
      for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) points.push(new THREE.Vector3(x, y, z))
    }
    addBox(-w, w, 0, 0, -d, d)
    if (bounds) addBox(bounds.minX, bounds.maxX, bounds.minY, bounds.maxY, bounds.minZ, bounds.maxZ)
    if (bounds && dimensions) addBox(bounds.minX, bounds.maxX + 260, bounds.maxY, bounds.maxY + 140, bounds.maxZ, bounds.maxZ)
    if (!bounds && preset !== 'Top') addBox(-w, w, 0, 450, -d, 0) // Room for the first monitor.

    let position: THREE.Vector3, target: THREE.Vector3
    if (preset === 'Seated') {
      position = new THREE.Vector3(0, 450, d + 150)
      target = bounds
        ? new THREE.Vector3((bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2, (bounds.minZ + bounds.maxZ) / 2)
        : new THREE.Vector3(0, 250, 0)
    } else {
      let dir: THREE.Vector3
      if (preset === 'Fit') dir = this.camera.position.clone().sub(this.controls.target).normalize()
      else {
        const [azimuth, elevation] = { Perspective: [24, 20], Front: [0, 0], Top: [0, 85] }[preset]
        dir = new THREE.Vector3(Math.sin(azimuth * RAD) * Math.cos(elevation * RAD), Math.sin(elevation * RAD), Math.cos(azimuth * RAD) * Math.cos(elevation * RAD))
      }
      const box = new THREE.Box3().setFromPoints(points)
      target = box.getCenter(new THREE.Vector3())
      if (preset === 'Front' && bounds) target.y = (bounds.minY + bounds.maxY) / 2
      position = target.clone().addScaledVector(dir, this.distanceToFit(points, target, dir))
    }

    this.moveCamera(position, target, preset === 'Seated' ? SEATED_LENS : LENS, animate)
  }

  private moveCamera(position: THREE.Vector3, target: THREE.Vector3, lens: number, animate: boolean) {
    // A preset or reveal establishes a new pan boundary, even if it frames only monitors.
    this.lastGoodView = null
    const from: [THREE.Vector3, THREE.Vector3] = [this.camera.position.clone(), this.controls.target.clone()]
    // Seated may need to look up or sideways past the orbit limits. They apply again on the next orbit.
    const s = new THREE.Spherical().setFromVector3(position.clone().sub(target))
    this.controls.maxPolarAngle = Math.max(MAX_POLAR, s.phi)
    this.controls.minAzimuthAngle = Math.min(-MAX_AZIMUTH, s.theta)
    this.controls.maxAzimuthAngle = Math.max(MAX_AZIMUTH, s.theta)

    if (animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      this.tween = { t0: performance.now(), from, to: [position, target], lens: [this.camera.fov, lens] }
    } else {
      this.tween = null
      this.setLens(lens)
      this.camera.position.copy(position)
      this.controls.target.copy(target)
      this.controls.update()
    }
    this.invalidate()
  }

  private distanceToFit(points: THREE.Vector3[], target: THREE.Vector3, dir: THREE.Vector3) {
    const right = new THREE.Vector3(0, 1, 0).cross(dir).normalize()
    const up = dir.clone().cross(right)
    const tanV = Math.tan((LENS * RAD) / 2) * 0.86
    const tanH = tanV * this.camera.aspect
    return Math.max(300, ...points.map((p) => {
      const r = p.clone().sub(target)
      return r.dot(dir) + Math.max(Math.abs(r.dot(right)) / tanH, Math.abs(r.dot(up)) / tanV)
    }))
  }

  /* ---------- Pointer ---------- */

  private aim(e: { clientX: number; clientY: number }) {
    const r = this.renderer.domElement.getBoundingClientRect()
    this.camera.updateMatrixWorld()
    this.raycaster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera)
    return this.raycaster.ray
  }

  private overKnob(e: PointerEvent) {
    if (!this.handle.visible) return false
    const r = this.renderer.domElement.getBoundingClientRect()
    const p = this.knob.getWorldPosition(new THREE.Vector3()).project(this.camera)
    return p.z < 1 && Math.hypot(((p.x + 1) / 2) * r.width + r.left - e.clientX, ((1 - p.y) / 2) * r.height + r.top - e.clientY) <= (e.pointerType === 'touch' ? 24 : 15)
  }

  private pick(e: PointerEvent) {
    this.aim(e)
    const hit = this.raycaster.intersectObjects([...this.monitors.values(), ...this.arms.values()].flatMap((m) => m.pickable).filter((o) => o.visible && o.parent?.visible), false)[0]
    return hit ? { uid: hit.object.userData.uid as number, point: hit.point } : null
  }

  private elevation() {
    const v = this.camera.position.clone().sub(this.controls.target)
    return Math.asin(v.y / v.length()) / RAD
  }

  private onDown = (e: PointerEvent) => {
    if (e.button !== 0 || this.pointer) return
    this.host.focus({ preventScroll: true })
    const { layout, selected, viewOnly } = this.store.get()
    this.pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false, hit: null, drag: null }

    if (viewOnly) {
      this.pointer.hit = this.pick(e)?.uid ?? null
      return
    }
    if (selected !== null && this.overKnob(e)) {
      const m = findMonitor(layout, selected)!
      const center = this.handle.position.clone()
      const plane = this.elevation() > 15 ? new THREE.Plane(new THREE.Vector3(0, 1, 0), -center.y) : null
      const at = plane && this.aim(e).intersectPlane(plane, new THREE.Vector3())
      this.pointer.hit = selected
      this.pointer.drag = {
        kind: 'angle', uid: selected, start: m.angle, center, plane: at ? plane : null,
        from: at ? Math.atan2(at.x - center.x, at.z - center.z) : e.clientX,
        pxPerRadius: HANDLE_RADIUS / this.mmPerPixel(center),
      }
    } else {
      const hit = this.pick(e)
      if (!hit) return // Empty space: OrbitControls takes it.
      const start = findMonitor(layout, hit.uid)!
      const vertical = start.mode === 'mount' && this.elevation() <= 60
      const normal = new THREE.Vector3(0, 0, 1)
      if (!vertical) {
        // Only x changes, so use the plane through the x axis that faces the camera most directly.
        this.camera.getWorldDirection(normal)
        normal.x = 0
        normal.normalize()
      }
      this.pointer.hit = hit.uid
      this.pointer.drag = {
        kind: 'move', uid: hit.uid, start, vertical, from: hit.point,
        plane: new THREE.Plane().setFromNormalAndCoplanarPoint(normal, hit.point),
      }
    }
    this.controls.enabled = false
    this.renderer.domElement.setPointerCapture(e.pointerId)
  }

  private onMove = (e: PointerEvent) => {
    const p = this.pointer
    if (!p) {
      if (e.buttons === 0) this.renderer.domElement.style.cursor = this.overKnob(e) ? 'ew-resize' : this.pick(e) ? 'grab' : ''
      return
    }
    if (e.pointerId !== p.id) return
    if (!p.moved) {
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < CLICK_PX) return
      p.moved = true
      if (p.drag) {
        this.store.select(p.drag.uid)
        this.store.begin()
        this.renderer.domElement.style.cursor = p.drag.kind === 'move' ? 'grabbing' : 'ew-resize'
      }
    }
    const drag = p.drag
    if (!drag) return
    const ray = this.aim(e)
    if (drag.kind === 'move') {
      const at = ray.intersectPlane(drag.plane, new THREE.Vector3())
      if (!at) return
      const d = at.sub(drag.from)
      this.store.drag(drag.uid,
        { x: drag.start.x + d.x, y: drag.vertical ? drag.start.y + d.y : drag.start.y, z: drag.start.z },
        { x: true, y: drag.vertical }, !e.altKey)
    } else {
      let turned: number
      if (drag.plane) {
        const at = ray.intersectPlane(drag.plane, new THREE.Vector3())
        if (!at) return
        turned = Math.atan2(at.x - drag.center.x, at.z - drag.center.z) - drag.from
        turned = Math.atan2(Math.sin(turned), Math.cos(turned))
      } else turned = (e.clientX - drag.from) / drag.pxPerRadius
      this.store.setAngle(drag.uid, drag.start + turned / RAD)
    }
  }

  private onUp = (e: PointerEvent) => {
    const p = this.pointer
    if (!p || e.pointerId !== p.id) return
    this.pointer = null
    this.controls.enabled = true
    this.renderer.domElement.style.cursor = ''
    if (p.moved) { if (p.drag) this.store.end() }
    else if (e.type === 'pointerup') this.store.select(p.hit)
  }
}
