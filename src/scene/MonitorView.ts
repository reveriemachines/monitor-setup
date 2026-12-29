import * as THREE from 'three'
import { STAND_BASE_HEIGHT, STAND_COLUMN } from '../core/geometry'
import type { MonitorSpec, MonitorState } from '../core/types'
import { bodyGeometry, outlineGeometry, screenEdgeGeometry, screenGeometry } from './meshes'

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
    const metal = own(new THREE.MeshStandardMaterial({ color: light ? '#b9bcc1' : '#3a3c41', roughness: 0.5, metalness: 0.2 }))
    const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const m = new THREE.Mesh(geometry, material)
      m.castShadow = m.receiveShadow = true
      m.userData.uid = uid
      this.pickable.push(m)
      return m
    }

    this.turn.add(mesh(own(bodyGeometry(spec)), housing), mesh(own(screenGeometry(spec)), this.screen))
    this.turn.add(new THREE.LineLoop(own(screenEdgeGeometry(spec)), own(new THREE.LineBasicMaterial({ color: light ? '#6d7177' : '#70757d' }))))
    this.outline = new THREE.Mesh(own(outlineGeometry(spec, 5)), own(new THREE.MeshBasicMaterial({ color: '#1f6feb', side: THREE.BackSide })))
    this.outline.visible = false
    this.turn.add(this.outline)

    this.plate = mesh(box, metal)
    this.plate.scale.set(110, 110, 12)
    this.plate.position.z = -spec.bodyDepthMm - 6
    this.turn.add(this.plate)

    if (spec.stand) {
      const s = spec.stand
      const base = mesh(box, metal)
      base.scale.set(s.baseWidthMm, STAND_BASE_HEIGHT, s.baseDepthMm)
      base.position.set(0, STAND_BASE_HEIGHT / 2, -s.baseOffsetMm)
      this.column = mesh(box, metal)
      this.column.position.z = -spec.bodyDepthMm - STAND_COLUMN.depth / 2
      this.stand.add(base, this.column)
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
      this.column.scale.set(STAND_COLUMN.width, m.y, STAND_COLUMN.depth)
      this.column.position.y = m.y / 2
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
