import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ShareLink } from '../src/state/share'
import { Store } from '../src/state/store'
import { build, catalog, QHD } from './helpers'

const replaceState = vi.fn()
beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('localStorage', { getItem: () => null })
  replaceState.mockClear()
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    location: { hash: '' }, history: { replaceState }, setTimeout,
  }))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('preserves layout identity, redo and the URL for equivalent edits', () => {
  const store = new Store(catalog, build(QHD))
  const link = new ShareLink(store)
  link.connect()
  const initial = store.get().layout
  store.move(1, { x: 50 })
  store.undo()
  store.setContent(initial.monitors[0].content)
  store.setTilt(1, 0.1)
  store.setDesk({ width: initial.desk.width })
  store.drag(1, { x: 0 }, { x: true, y: false }, true)
  store.begin()
  store.move(1, { x: 10 })
  store.move(1, { x: 0 })
  store.end()
  expect(store.get().layout).toBe(initial)
  expect(store.get()).toMatchObject({ canUndo: false, canRedo: true })
  vi.advanceTimersByTime(1000)
  expect(replaceState).not.toHaveBeenCalled()
  store.redo()
  expect(store.get().layout.monitors[0].x).toBe(50)
  vi.advanceTimersByTime(1000)
  expect(replaceState).toHaveBeenCalledTimes(1)
  link.dispose()
})

it('removes share listeners and cancels pending writes on disposal', () => {
  const store = new Store(catalog)
  const link = new ShareLink(store)
  link.connect()
  store.add(QHD)
  link.dispose()
  expect(vi.getTimerCount()).toBe(0)
  store.move(1, { x: 50 })
  window.location.hash = '#v1_1200.600'
  window.dispatchEvent(new Event('hashchange'))
  window.dispatchEvent(new Event('pagehide'))
  vi.advanceTimersByTime(1000)
  expect(store.get().layout.monitors).toHaveLength(1)
  expect(replaceState).not.toHaveBeenCalled()
  link.connect()
  window.dispatchEvent(new Event('hashchange'))
  expect(store.get().layout.desk.width).toBe(1200)
  link.dispose()
})
