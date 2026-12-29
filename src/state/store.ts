import { useSyncExternalStore } from 'react'
import { findMonitor, specOf } from '../core/geometry'
import { defaultUnit, measure, type Measurements, type Unit } from '../core/measure'
import { findOverlaps, findStandWarnings, type Warning } from '../core/overlap'
import * as place from '../core/placement'
import { snapMonitor, type Guide } from '../core/snapping'
import { isRoomId, ROOMS, type RoomId } from '../core/rooms'
import type { Catalog, Desk, Layout, Support, Vec3 } from '../core/types'

const HISTORY = 100
const ROOM_KEY = 'monitor-arranger-room'

/** The backdrop used last in this browser. Storage can be blocked, so it is only a convenience. */
function savedRoom(): RoomId {
  try {
    const id = localStorage.getItem(ROOM_KEY)
    if (isRoomId(id)) return id
  } catch { /* Use the default. */ }
  return ROOMS[0].id
}

export interface AppState {
  readonly layout: Layout
  readonly selected: number | null
  readonly unit: Unit
  readonly message: { text: string; key: number } | null
  readonly snapping: boolean
  readonly dimensions: boolean
  /** The backdrop. It isn't part of the layout, so undo and links leave it alone. */
  readonly room: RoomId
  /** Guide lines for the snaps that hold right now. */
  readonly guides: readonly Guide[]
  /** Small screens can look at a layout but not change it. */
  readonly viewOnly: boolean
  readonly canUndo: boolean
  readonly canRedo: boolean
}

/** Holds the layout, selection and history. Every layout change goes through here. */
export class Store {
  private state: AppState
  private listeners = new Set<() => void>()
  private past: Layout[] = []
  private future: Layout[] = []
  /** Layout before the current drag, so the whole drag is one undo step. */
  private gestureStart: Layout | null = null
  /** Consecutive turns of one monitor are calculated from where the first began. */
  private turn: { uid: number; start: Layout; last: Layout } | null = null
  private messageKey = 0
  private derivedFor: Layout | null = null
  private derivedValue: { warnings: Warning[]; measurements: Measurements } | null = null
  /** Screen distance between two positions. The scene sets this, so snapping can follow the zoom level. */
  toPx: (from: Vec3, to: Vec3) => number = () => 0

  constructor(readonly catalog: Catalog, layout: Layout = place.emptyLayout()) {
    this.state = { layout, selected: null, unit: defaultUnit(navigator.language), message: null, snapping: true, dimensions: false, room: savedRoom(), guides: [], viewOnly: false, canUndo: false, canRedo: false }
  }

  get = () => this.state
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }

  private set(patch: Partial<AppState>) {
    const next = { ...this.state, ...patch, canUndo: this.past.length > 0, canRedo: this.future.length > 0 }
    if (next.selected !== null && !findMonitor(next.layout, next.selected)) next.selected = null
    this.state = next
    this.listeners.forEach((fn) => fn())
  }

  /** Warnings and measurements, worked out once per layout. */
  derived() {
    const { layout } = this.state
    if (this.derivedFor !== layout || !this.derivedValue) {
      const overlaps = findOverlaps(this.catalog, layout)
      this.derivedFor = layout
      this.derivedValue = {
        warnings: [...overlaps, ...findStandWarnings(this.catalog, layout)],
        measurements: measure(this.catalog, layout, overlaps),
      }
    }
    return this.derivedValue
  }

  private record(before: Layout) {
    this.past = [...this.past, before].slice(-HISTORY)
    this.future = []
  }

  /** Applies a layout change as one undo step, or as part of the current drag. */
  private apply(change: place.Change, extra: Partial<AppState> = {}) {
    if (this.state.viewOnly) return
    if (change.message) extra = { ...extra, message: { text: change.message, key: ++this.messageKey } }
    if (change.layout !== this.state.layout) {
      if (!this.gestureStart) this.record(this.state.layout)
      extra = { ...extra, layout: change.layout }
    }
    if (Object.keys(extra).length) this.set(extra)
  }

  get inGesture() { return this.gestureStart !== null }
  begin() { this.gestureStart ??= this.state.layout }
  end() {
    const start = this.gestureStart
    if (!start) return
    this.gestureStart = null
    if (JSON.stringify(start) !== JSON.stringify(this.state.layout)) this.record(start)
    this.set({ guides: [] })
  }

  undo() {
    this.end()
    if (this.state.viewOnly) return
    const layout = this.past.pop()
    if (!layout) return
    this.future.push(this.state.layout)
    this.set({ layout })
  }
  redo() {
    this.end()
    if (this.state.viewOnly) return
    const layout = this.future.pop()
    if (!layout) return
    this.past.push(this.state.layout)
    this.set({ layout })
  }

  select(uid: number | null) { if (uid !== this.state.selected) this.set({ selected: uid }) }
  dismissMessage(key: number) { if (this.state.message?.key === key) this.set({ message: null }) }
  setUnit(unit: Unit) { this.set({ unit }) }
  setSnapping(snapping: boolean) { this.set({ snapping }) }
  setRoom(room: RoomId) {
    this.set({ room })
    try { localStorage.setItem(ROOM_KEY, room) } catch { /* Still applies until the page closes. */ }
  }
  setDimensions(dimensions: boolean) { this.set({ dimensions }) }
  setViewOnly(viewOnly: boolean) { if (viewOnly !== this.state.viewOnly) { this.end(); this.set({ viewOnly }) } }
  say(text: string) { this.set({ message: { text, key: ++this.messageKey } }) }

  /** Replaces everything, for opening a link. */
  load(layout: Layout) {
    this.gestureStart = null
    this.past = []
    this.future = []
    this.set({ layout, selected: null, guides: [] })
  }

  add(catalogId: string) {
    this.end()
    const r = place.addMonitor(this.catalog, this.state.layout, catalogId)
    this.apply(r, r.uid ? { selected: r.uid } : {})
  }
  duplicate(uid: number) {
    this.end()
    const r = place.duplicateMonitor(this.catalog, this.state.layout, uid)
    this.apply(r, r.uid ? { selected: r.uid } : {})
  }
  remove(uid: number) {
    this.end()
    this.apply({ layout: place.deleteMonitor(this.state.layout, uid) })
  }
  move(uid: number, to: { x?: number; y?: number; z?: number }) {
    this.apply({ layout: place.moveMonitor(this.catalog, this.state.layout, uid, to) })
  }
  /** Moves during a drag, and snaps along the axes the drag controls. */
  drag(uid: number, to: { x?: number; y?: number; z?: number }, axes: { x: boolean; y: boolean }, snap: boolean) {
    const moved = place.moveMonitor(this.catalog, this.state.layout, uid, to)
    const r = snap && this.state.snapping ? snapMonitor(this.catalog, moved, uid, axes, this.toPx) : { layout: moved, guides: [] }
    this.apply({ layout: r.layout }, r.guides.length || this.state.guides.length ? { guides: r.guides } : {})
  }
  setContent(content: string, uid?: number) { this.apply({ layout: place.setContent(this.state.layout, content, uid) }) }
  setAngle(uid: number, angle: number) {
    const now = this.state.layout
    if (this.turn?.uid !== uid || this.turn.last !== now) this.turn = { uid, start: now, last: now }
    const layout = place.setAngle(this.catalog, this.turn.start, uid, angle)
    if (findMonitor(layout, uid)?.angle === findMonitor(now, uid)?.angle) return
    this.turn.last = layout
    this.apply({ layout })
  }
  setTilt(uid: number, tilt: number) { this.apply({ layout: place.setTilt(this.catalog, this.state.layout, uid, tilt) }) }
  setMode(uid: number, support: Support) { this.apply(place.setMode(this.catalog, this.state.layout, uid, support)) }
  setArm(uid: number, arm: { length?: number; clampX?: number }) { this.apply({ layout: place.setArm(this.catalog, this.state.layout, uid, arm) }) }
  shareArm(uid: number, other: number | null) { this.apply(place.shareArm(this.catalog, this.state.layout, uid, other)) }
  rotate(uid: number) { this.apply(place.rotateMonitor(this.catalog, this.state.layout, uid)) }
  setDesk(desk: Partial<Desk>) {
    const now = this.state.layout, layout = place.setDesk(this.catalog, now, desk)
    const same = (Object.keys(layout.desk) as (keyof Desk)[]).every((k) => layout.desk[k] === now.desk[k])
    if (!same) this.apply({ layout })
  }
  spec(uid: number) { return specOf(this.catalog, findMonitor(this.state.layout, uid)!) }
}

export const useAppState = (store: Store) => useSyncExternalStore(store.subscribe, store.get)
