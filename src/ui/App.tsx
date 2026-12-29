import { useCallback, useEffect, useRef, useState } from 'react'
import { PRESETS, SceneView } from '../scene/SceneView'
import { useAppState, type Store } from '../state/store'
import { CatalogPanel } from './CatalogPanel'
import { Button } from './controls'
import { handleShortcut } from './shortcuts'
import { SidePanel } from './SidePanel'

export function App({ store }: { store: Store }) {
  const { layout, selected, message, unit, canUndo, canRedo } = useAppState(store)
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<SceneView | null>(null)
  const [no3d, setNo3d] = useState(false)
  const focusScene = useCallback(() => host.current?.focus({ preventScroll: true }), [])

  useEffect(() => {
    try {
      view.current = new SceneView(host.current!, store)
    } catch (error) {
      console.error(error)
      setNo3d(true)
      return
    }
    if (import.meta.env.DEV) Object.assign(window, { __app: { store, view: view.current } })
    return () => { view.current?.dispose(); view.current = null }
  }, [store])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement
      if (el instanceof HTMLInputElement && el.type !== 'range') return
      if (handleShortcut(store, e, el === host.current || el === document.body || el === null)) e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [store])

  useEffect(() => {
    if (!message) return
    const t = setTimeout(() => store.dismissMessage(message.key), 6000)
    return () => clearTimeout(t)
  }, [store, message])

  return (
    <div className="app">
      <header className="toolbar" role="toolbar" aria-label="Tools">
        <div className="group">
          <Button reason={canUndo ? null : 'Nothing to undo'} onClick={() => store.undo()}>Undo</Button>
          <Button reason={canRedo ? null : 'Nothing to redo'} onClick={() => store.redo()}>Redo</Button>
        </div>
        <div className="group" role="group" aria-label="Camera view">
          {PRESETS.map((p) => <Button key={p} onClick={() => view.current?.setView(p)}>{p}</Button>)}
        </div>
        <div className="group segmented" role="group" aria-label="Units">
          <Button aria-pressed={unit === 'cm'} aria-label="Centimeters" onClick={() => store.setUnit('cm')}>cm</Button>
          <Button aria-pressed={unit === 'in'} aria-label="Inches" onClick={() => store.setUnit('in')}>in</Button>
        </div>
      </header>
      <CatalogPanel store={store} focusScene={focusScene} />
      <main className="stage">
        {no3d
          ? <p className="overlay center" role="alert">This browser can't display 3D graphics. Turn on hardware acceleration or try another browser.</p>
          : <div ref={host} className="scene" tabIndex={0} role="application" aria-label="3D desk. Use the arrow keys, W and S to move the selected monitor." />}
        {!no3d && !layout.monitors.length && <p className="overlay center">Add a monitor from the list to start.</p>}
        {selected !== null && !no3d && <p className="overlay hint"><kbd>W</kbd> back <kbd>S</kbd> forward</p>}
        <div className="messages" role="status" aria-live="polite">{message && <p key={message.key}>{message.text}</p>}</div>
      </main>
      <SidePanel store={store} />
    </div>
  )
}
