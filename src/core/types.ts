import type { TopId } from './tops'

/** Distances are millimeters (stored to 0.1 mm), angles are whole degrees. */
export type Orientation = 0 | 90 | 180 | 270
export type Mode = 'stand' | 'mount'
/** What the user picks. An arm is a mount with something visible holding it. */
export type Support = Mode | 'arm'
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
  /** Base outline as fractions of its width and depth, from its center. Left out: a rectangle. */
  basePlan?: [number, number][]
  /** The base is a strip this wide along basePlan, open between its first and last points, instead of a full plate. */
  baseBandMm?: number
  /** Left out: a plain column directly behind the body. */
  column?: {
    widthMm: number
    depthMm: number
    /** Column height at the lowest and highest settings. */
    minHeightMm: number
    maxHeightMm: number
    /** How far the column's center sits behind the front face, at its top and foot. */
    topBehindMm: number
    footBehindMm: number
    armWidthMm: number
    armHeightMm: number
    /** Where the arm meets the body, up from its center. */
    armYMm: number
    /** Fixed height of the arm's joint on the column. Left out: the arm stays level. */
    jointMm?: number
  }
}

/** The shape behind the screen. Left out: a typical shape for the body's depth. */
export interface BackSpec {
  edgeMm: number
  /** Distance over which the back swells from the edge to its full depth. */
  sideRiseMm?: number
  topRiseMm?: number
  bottomRiseMm?: number
  color?: string
  /** A round section between the body and the stand, from this depth out to bodyDepthMm. */
  hub?: { diameterMm: number; tipDiameterMm: number; fromMm: number }
}

/** Mounting holes, as stated by the monitor's maker. Never guessed. */
export interface VesaSpec {
  /** Width and height of each hole pattern. Empty when the maker's pages don't confirm one. */
  patternsMm: [number, number][]
  /** The maker's page or document that states it. */
  source: string
  /** Extra parts needed, or why nothing is confirmed. Required when there are no patterns. */
  note?: string
}

/** Weights as stated by the monitor's maker. Null when the maker doesn't publish one. Never guessed. */
export interface WeightSpec {
  withoutStandKg: number | null
  withStandKg: number | null
  source: string
  /** Required when there is no figure at all. */
  note?: string
}

export interface MonitorSpec {
  id: string
  name: string
  /** Used by the brand filter. Entries without one are listed under "Other". */
  brand?: string
  placeholder: boolean
  /** Required on real models. Placeholders have none. */
  vesa?: VesaSpec
  /** Required on real models. Placeholders have none. */
  weight?: WeightSpec
  /** Parts of a real model whose sizes the maker doesn't publish, in plain words. */
  estimated?: string[]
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
  back?: BackSpec
}

export type Catalog = ReadonlyMap<string, MonitorSpec>

/** A generic desk arm, in whole millimeters. */
export interface ArmState {
  /** Reach when stretched out. */
  readonly length: number
  /** Where it clamps to the back edge, from the desk's center. */
  readonly clampX: number
  /** The monitor on the other arm of the same clamp and post, which points back here and has the same clampX. */
  readonly with?: number
}

export interface MonitorState {
  /** Session-only key. Never stored in a link. */
  readonly uid: number
  readonly catalogId: string
  readonly mode: Mode
  /** Only on mounted monitors. Left out: nothing visible holds the monitor. */
  readonly arm?: ArmState
  readonly x: number
  readonly y: number
  readonly z: number
  readonly angle: number
  readonly tilt: number
  readonly orientation: Orientation
  readonly content: string
}

export interface Desk { readonly width: number; readonly depth: number; readonly top: TopId }

/** The single source of truth for the scene, measurements, warnings and link. */
export interface Layout {
  readonly desk: Desk
  readonly monitors: readonly MonitorState[]
}
