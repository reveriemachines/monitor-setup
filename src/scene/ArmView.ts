import * as THREE from 'three'
import { armPose, CLAMP, LINK, LINK_STEP, POST_RADIUS } from '../core/arm'
import type { Desk, MonitorSpec, MonitorState, Vec3 } from '../core/types'

const box = new THREE.BoxGeometry(1, 1, 1)
const tube = new THREE.CylinderGeometry(1, 1, 1, 32)
const metal = new THREE.MeshStandardMaterial({ color: '#34363b', roughness: 0.45, metalness: 0.3 })
const joint = new THREE.MeshStandardMaterial({ color: '#4c4f56', roughness: 0.4, metalness: 0.35 })
const UP = new THREE.Vector3(0, 1, 0)

/** A link with rounded ends, one unit long along z, seen from above. */
const link = (() => {
  // Drawn at 260 mm. Its ends stretch a little on other lengths, under the round joints that cover them.
  const r = LINK.width / 2, half = 130, s = new THREE.Shape()
  s.absarc(half, 0, r, -Math.PI / 2, Math.PI / 2, false)
  s.absarc(-half, 0, r, Math.PI / 2, Math.PI * 1.5, false)
  const g = new THREE.ExtrudeGeometry(s, { depth: LINK.height - 6, bevelEnabled: true, bevelSize: 3, bevelThickness: 3, bevelSegments: 3, curveSegments: 16 })
  return g.translate(0, 0, -(LINK.height - 6) / 2).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2).scale(1, 1, 1 / 260)
})()

/** The clamp, post, two links and neck that hold one monitor. */
export class ArmView {
  readonly group = new THREE.Group()
  /** Clicking or dragging the arm acts on its monitor. */
  readonly pickable: THREE.Mesh[] = []
  private base = new THREE.Group()
  private post: THREE.Mesh
  private collar: THREE.Mesh
  private lower: THREE.Mesh
  private upper: THREE.Mesh
  private elbow: THREE.Mesh
  private wrist: THREE.Mesh
  private neck: THREE.Mesh
  private last: [MonitorState, Desk, number | null] | null = null

  constructor(uid: number, readonly spec: MonitorSpec, deskThickness: number) {
    const mesh = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const m = new THREE.Mesh(geometry, material)
      m.castShadow = m.receiveShadow = true
      m.userData.uid = uid
      this.pickable.push(m)
      parent.add(m)
      return m
    }
    const block = (w: number, h: number, d: number, y: number, z: number) => {
      const m = mesh(this.base, box, metal)
      m.scale.set(w, h, d)
      m.position.set(0, y, z)
    }
    const round = (parent: THREE.Object3D, r: number, h: number, y: number, material: THREE.Material) => {
      const m = mesh(parent, tube, material)
      m.scale.set(r, h, r)
      m.position.y = y
      return m
    }
    // The post stands 45 mm in from the back edge. The clamp wraps around that edge.
    block(CLAMP.width, CLAMP.height, CLAMP.depth, CLAMP.height / 2, CLAMP.offset)
    block(70, deskThickness + 60, 8, 10 - (deskThickness + 60) / 2, -51)
    block(70, 8, 60, -deskThickness - 46, -25)
    round(this.base, 6, 42, -deskThickness - 21, joint)
    round(this.base, 20, 6, -deskThickness - 3, joint)
    this.post = round(this.base, POST_RADIUS, 1, 0, metal)
    this.collar = round(this.group, 27, LINK.height + 10, 0, joint)

    this.lower = mesh(this.group, link, metal)
    this.upper = mesh(this.group, link, metal)
    this.elbow = round(this.group, 25, LINK_STEP + LINK.height + 8, 0, joint)
    this.wrist = round(this.group, 21, 54, 0, joint)
    this.neck = round(this.group, 15, 1, 0, joint)
    this.group.add(this.base)
  }

  /** `partnerHeight` is how high the post goes for a monitor that shares it. The higher one draws the post and clamp. */
  update(m: MonitorState, desk: Desk, partnerHeight: number | null) {
    if (this.last && this.last[0] === m && this.last[1] === desk && this.last[2] === partnerHeight) return
    this.last = [m, desk, partnerHeight]
    const p = armPose(this.spec, m, desk)
    this.base.visible = partnerHeight === null || p.post.y > partnerHeight || (p.post.y === partnerHeight && m.uid < m.arm!.with!)
    this.base.position.set(p.post.x, 0, p.post.z)
    this.post.scale.y = p.post.y
    this.post.position.y = p.post.y / 2
    this.collar.position.set(p.post.x, p.post.y, p.post.z)
    const step = (v: Vec3, by: number) => new THREE.Vector3(v.x, v.y + by, v.z)
    const span = (mesh: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3) => {
      mesh.position.addVectors(from, to).multiplyScalar(0.5)
      mesh.scale.z = Math.max(1, from.distanceTo(to))
      mesh.lookAt(to)
    }
    const top = step(p.elbow, LINK_STEP), end = step(p.end, 0), plate = step(p.plate, 0)
    span(this.lower, step(p.post, 0), step(p.elbow, 0))
    span(this.upper, top, end)
    this.elbow.position.set(p.elbow.x, p.elbow.y + LINK_STEP / 2, p.elbow.z)
    this.wrist.position.copy(end)
    this.neck.position.addVectors(end, plate).multiplyScalar(0.5)
    this.neck.scale.y = end.distanceTo(plate)
    this.neck.quaternion.setFromUnitVectors(UP, plate.sub(end).normalize())
  }

  /** Its shapes and materials are shared by every arm, so there is nothing else to free. */
  dispose() { this.group.removeFromParent() }
}
