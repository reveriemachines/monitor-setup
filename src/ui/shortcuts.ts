import { findMonitor } from '../core/geometry'
import type { SceneView } from '../scene/SceneView'
import type { Store } from '../state/store'

/** Handles a key press. `inScene` is true when the scene, or nothing in particular, has focus. Returns true if used. */
export function handleShortcut(store: Store, view: SceneView | null, e: KeyboardEvent, inScene: boolean): boolean {
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key
  const command = e.metaKey || e.ctrlKey
  if (command && !e.altKey && key === 'z') {
    if (e.shiftKey) store.redo()
    else store.undo()
    return true
  }
  if (!inScene || e.altKey || store.inGesture) return false
  const { layout, selected } = store.get()
  const m = selected === null ? undefined : findMonitor(layout, selected)
  if (!command && view && moveCamera(view, key, e.shiftKey, !m)) return true
  if (!m) return false
  if (command) {
    if (key !== 'd') return false
    store.duplicate(m.uid)
    return true
  }
  const by = e.shiftKey ? 1 : 10
  // Physical keys, so [ and ] keep working with Shift and on other keyboard layouts.
  const turn = e.code === 'BracketLeft' || key === '[' ? -1 : e.code === 'BracketRight' || key === ']' ? 1 : 0
  if (turn) { store.setAngle(m.uid, m.angle + turn); return true }
  switch (key) {
    case 'ArrowLeft': store.move(m.uid, { x: m.x - by }); return true
    case 'ArrowRight': store.move(m.uid, { x: m.x + by }); return true
    case 'ArrowUp': store.move(m.uid, { y: m.y + by }); return true
    case 'ArrowDown': store.move(m.uid, { y: m.y - by }); return true
    case 'w': store.move(m.uid, { z: m.z - by }); return true
    case 's': store.move(m.uid, { z: m.z + by }); return true
    case 'r': store.rotate(m.uid); return true
    case 'Delete': case 'Backspace': store.remove(m.uid); return true
    case 'Escape': store.select(null); return true
  }
  return false
}

/** Camera keys, so looking around never needs a pointer. Arrow keys belong to the selected monitor if there is one. */
function moveCamera(view: SceneView, key: string, shift: boolean, arrows: boolean): boolean {
  if (key === '+' || key === '=') { view.nudge({ zoom: 0.9 }); return true }
  if (key === '-' || key === '_') { view.nudge({ zoom: 1 / 0.9 }); return true }
  if (!arrows) return false
  switch (key) {
    case 'ArrowLeft': view.nudge(shift ? { panX: -40 } : { azimuth: -5 }); return true
    case 'ArrowRight': view.nudge(shift ? { panX: 40 } : { azimuth: 5 }); return true
    case 'ArrowUp': view.nudge(shift ? { panY: 40 } : { elevation: 5 }); return true
    case 'ArrowDown': view.nudge(shift ? { panY: -40 } : { elevation: -5 }); return true
  }
  return false
}
