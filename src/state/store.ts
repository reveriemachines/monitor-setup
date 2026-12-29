import { useSyncExternalStore } from 'react'
import { findMonitor, specOf } from '../core/geometry'
import { defaultUnit, type Unit } from '../core/measure'
import * as place from '../core/placement'
import type { Catalog, Desk, Layout, Mode } from '../core/types'

const HISTORY = 100

export interface AppState {
  readonly layout: Layout
  readonly selected: number | null
  readonly unit: Unit
  readonly message: { text: string; key: number } | null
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

  constructor(readonly catalog: Catalog, layout: Layout = place.emptyLayout()) {
    this.state = { layout, selected: null, unit: defaultUnit(navigator.language), message: null, canUndo: false, canRedo: false }
  }

  get = () => this.state
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }

  private set(patch: Partial<AppState>) {
    const next = { ...this.state, ...patch, canUndo: this.past.length > 0, canRedo: this.future.length > 0 }
    if (next.selected !== null && !findMonitor(next.layout, next.selected)) next.selected = null
    this.state = next
    this.listeners.forEach((fn) => fn())
  }

  private record(before: Layout) {
    this.past = [...this.past, before].slice(-HISTORY)
    this.future = []
  }

  /** Applies a layout change as one undo step, or as part of the current drag. */
  private apply(change: place.Change, extra: Partial<AppState> = {}) {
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
    this.set({})
  }

  undo() {
    this.end()
    const layout = this.past.pop()
    if (!layout) return
    this.future.push(this.state.layout)
    this.set({ layout })
  }
  redo() {
    this.end()
    const layout = this.future.pop()
    if (!layout) return
    this.past.push(this.state.layout)
    this.set({ layout })
  }

  select(uid: number | null) { if (uid !== this.state.selected) this.set({ selected: uid }) }
  dismissMessage(key: number) { if (this.state.message?.key === key) this.set({ message: null }) }
  setUnit(unit: Unit) { this.set({ unit }) }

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
  setAngle(uid: number, angle: number) {
    const now = this.state.layout
    if (this.turn?.uid !== uid || this.turn.last !== now) this.turn = { uid, start: now, last: now }
    const layout = place.setAngle(this.catalog, this.turn.start, uid, angle)
    if (findMonitor(layout, uid)?.angle === findMonitor(now, uid)?.angle) return
    this.turn.last = layout
    this.apply({ layout })
  }
  setTilt(uid: number, tilt: number) { this.apply({ layout: place.setTilt(this.catalog, this.state.layout, uid, tilt) }) }
  setMode(uid: number, mode: Mode) { this.apply(place.setMode(this.catalog, this.state.layout, uid, mode)) }
  rotate(uid: number) { this.apply(place.rotateMonitor(this.catalog, this.state.layout, uid)) }
  setDesk(desk: Partial<Desk>) { this.apply({ layout: place.setDesk(this.state.layout, desk) }) }
  spec(uid: number) { return specOf(this.catalog, findMonitor(this.state.layout, uid)!) }
}

export const useAppState = (store: Store) => useSyncExternalStore(store.subscribe, store.get)
