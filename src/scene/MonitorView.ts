import * as THREE from 'three'
import { PLATE_MM, PLATE_WIDTH } from '../core/arm'
import { standColumn } from '../core/shape'
import type { MonitorSpec, MonitorState } from '../core/types'
import { backGeometry, baseGeometry, bodyGeometry, hubGeometry, outlineGeometry, screenEdgeGeometry, screenGeometry } from './meshes'

const RAD = Math.PI / 180
const box = new THREE.BoxGeometry(1, 1, 1)

/** One monitor drawn from its catalog entry and its state in the layout. */
export class MonitorView {
  readonly group = new THREE.Group()
  /** Parts that can be clicked and dragged. */
  readonly pickable: THREE.Mesh[] = []
  private tilt = new THREE.Group()
  private turn = new THREE.Group()
  private stand = new THREE.Group()
  private column: THREE.Mesh | null = null
  private arm: THREE.Mesh | null = null
  private plate: THREE.Mesh
  private outline: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>
  private screen: THREE.MeshBasicMaterial
  private owned: { dispose(): void }[] = []
  private state: MonitorState | null = null

  constructor(readonly uid: number, readonly spec: MonitorSpec) {
    const own = <T extends { dispose(): void }>(v: T) => { this.owned.push(v); return v }
    const color = new THREE.Color(spec.bodyColor)
    const light = color.getHSL({ h: 0, s: 0, l: 0 }).l > 0.4
    const housing = own(new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05 }))
    this.screen = own(new THREE.MeshBasicMaterial({ toneMapped: false }))
    const back = own(new THREE.MeshStandardMaterial({ color: spec.back?.color ?? spec.bodyColor, roughness: 0.5, metalness: 0.1 }))
    const metal = own(new THREE.MeshStandardMaterial({ color: spec.back?.color ?? (light ? '#b9bcc1' : '#3a3c41'), roughness: 0.5, metalness: 0.2 }))
    const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const m = new THREE.Mesh(geometry, material)
      m.castShadow = m.receiveShadow = true
      m.userData.uid = uid
      this.pickable.push(m)
      return m
    }

    this.turn.add(mesh(own(bodyGeometry(spec)), housing), mesh(own(backGeometry(spec)), back), mesh(own(screenGeometry(spec)), this.screen))
    this.turn.add(new THREE.LineLoop(own(screenEdgeGeometry(spec)), own(new THREE.LineBasicMaterial({ color: light ? '#6d7177' : '#70757d' }))))
    const hub = hubGeometry(spec)
    if (hub) this.turn.add(mesh(own(hub), back))
    this.outline = new THREE.Mesh(own(outlineGeometry(spec, 5)), own(new THREE.MeshBasicMaterial({ color: '#1f6feb', side: THREE.BackSide })))
    this.outline.visible = false
    this.turn.add(this.outline)

    this.plate = mesh(box, metal)
    this.plate.scale.set(PLATE_WIDTH, PLATE_WIDTH, PLATE_MM)
    this.plate.position.z = -spec.bodyDepthMm - PLATE_MM / 2
    this.turn.add(this.plate)

    if (spec.stand) {
      const base = mesh(own(baseGeometry(spec)), metal)
      base.position.z = -spec.stand.baseOffsetMm
      this.column = mesh(box, metal)
      this.column.matrixAutoUpdate = false
      this.stand.add(base, this.column)
      if (spec.stand.column) {
        this.arm = mesh(box, metal)
        this.arm.matrixAutoUpdate = false
        this.stand.add(this.arm)
      }
    }
    this.tilt.add(this.turn)
    this.group.add(this.tilt, this.stand)
  }

  update(m: MonitorState) {
    if (m === this.state) return
    this.state = m
    this.group.position.set(m.x, m.y, m.z)
    this.group.rotation.y = m.angle * RAD
    this.tilt.rotation.x = -m.tilt * RAD
    this.turn.rotation.z = -m.orientation * RAD
    this.stand.visible = m.mode === 'stand'
    this.plate.visible = m.mode === 'mount'
    this.stand.position.y = -m.y
    if (this.column) {
      const c = standColumn(this.spec, m)
      // Slanted boxes: the third row shifts z along the length.
      this.column.matrix.set(
        c.width, 0, 0, 0,
        0, c.height, 0, c.height / 2,
        0, c.topZ - c.footZ, c.depth, (c.topZ + c.footZ) / 2,
        0, 0, 0, 1)
      this.column.matrixWorldNeedsUpdate = true
      if (this.arm && c.arm) {
        const { from, to, width, height } = c.arm
        this.arm.matrix.set(
          width, 0, 0, 0,
          0, height, to.y - from.y, (to.y + from.y) / 2,
          0, 0, to.z - from.z, (to.z + from.z) / 2,
          0, 0, 0, 1)
        this.arm.matrixWorldNeedsUpdate = true
      }
    }
  }

  setPicture(texture: THREE.Texture) {
    if (this.screen.map === texture) return
    this.screen.map = texture
    this.screen.needsUpdate = true
  }

  setOutline(color: string | null) {
    this.outline.visible = color !== null
    if (color) this.outline.material.color.set(color)
  }
  dispose() { this.group.removeFromParent(); this.owned.forEach((o) => o.dispose()) }
}
