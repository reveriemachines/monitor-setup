/** Distances are millimeters (stored to 0.1 mm), angles are whole degrees. */
export type Orientation = 0 | 90 | 180 | 270
export type Mode = 'stand' | 'mount'
export type Side = 'top' | 'right' | 'bottom' | 'left'

export interface Vec3 { x: number; y: number; z: number }

export interface StandSpec {
  minTopMm: number
  maxTopMm: number
  baseWidthMm: number
  baseDepthMm: number
  baseOffsetMm: number
  canPivot: boolean
  tiltMinDeg: number
  tiltMaxDeg: number
}

export interface MonitorSpec {
  id: string
  name: string
  placeholder: boolean
  diagonalIn: number
  resolution: [number, number]
  activeWidthMm: number
  activeHeightMm: number
  curveRadiusMm: number | null
  bezelMm: Record<Side, number>
  outerWidthMm: number
  outerHeightMm: number
  bodyDepthMm: number
  bodyColor: string
  stand: StandSpec | null
}

export type Catalog = ReadonlyMap<string, MonitorSpec>

export interface MonitorState {
  /** Session-only key. Never stored in a link. */
  readonly uid: number
  readonly catalogId: string
  readonly mode: Mode
  readonly x: number
  readonly y: number
  readonly z: number
  readonly angle: number
  readonly tilt: number
  readonly orientation: Orientation
  readonly content: string
}

export interface Desk { readonly width: number; readonly depth: number }

/** The single source of truth for the scene, measurements, warnings and link. */
export interface Layout {
  readonly desk: Desk
  readonly monitors: readonly MonitorState[]
}
