import { useCallback, useEffect, useRef, useState } from 'react'
import { PRESETS, SceneView } from '../scene/SceneView'
import type { ShareLink } from '../state/share'
import { useAppState, type Store } from '../state/store'
import { CatalogPanel } from './CatalogPanel'
import { Button } from './controls'
import { handleShortcut } from './shortcuts'
import { SidePanel } from './SidePanel'
import { WarningAnnouncer } from './Warnings'

const SMALL = '(max-width: 1023px)'
const two = (n: number) => String(n).padStart(2, '0')
const imageName = (d = new Date()) => `monitor-layout-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.png`

export function App({ store, link }: { store: Store; link: ShareLink }) {
  const { layout, selected, message, unit, canUndo, canRedo, snapping, dimensions, viewOnly } = useAppState(store)
  const host = useRef<HTMLDivElement>(null)
  const view = useRef<SceneView | null>(null)
  const linkDialog = useRef<HTMLDialogElement>(null)
  const [address, setAddress] = useState('')
  const [no3d, setNo3d] = useState(false)
  const focusScene = useCallback(() => host.current?.focus({ preventScroll: true }), [])
  const reveal = useCallback((uids: number[]) => view.current?.reveal(uids), [])

  useEffect(() => {
    const small = window.matchMedia(SMALL)
    const update = () => store.setViewOnly(small.matches)
    update()
    small.addEventListener('change', update)
    return () => small.removeEventListener('change', update)
  }, [store])

  useEffect(() => {
    try {
      view.current = new SceneView(host.current!, store)
    } catch (error) {
      console.error(error)
      setNo3d(true)
      return
    }
    if (import.meta.env.MODE !== 'production') Object.assign(window, { __app: { store, view: view.current } })
    return () => { view.current?.dispose(); view.current = null }
  }, [store])

  // A link opened in this tab starts from the Perspective view.
  useEffect(() => {
    const onHash = () => view.current?.setView('Perspective')
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement
      if ((el instanceof HTMLInputElement && el.type !== 'range') || linkDialog.current?.open) return
      if (handleShortcut(store, view.current, e, el === host.current || el === document.body || el === null)) e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [store])

  useEffect(() => {
    if (!message) return
    const t = setTimeout(() => store.dismissMessage(message.key), Math.max(5000, message.text.length * 90))
    return () => clearTimeout(t)
  }, [store, message])

  const copyLink = async () => {
    const url = link.address()
    try {
      await navigator.clipboard.writeText(url)
      store.say('Link copied.')
    } catch {
      setAddress(url)
      linkDialog.current?.showModal()
    }
  }

  const exportImage = async () => {
    try {
      const url = URL.createObjectURL(await view.current!.exportImage())
      const a = document.createElement('a')
      a.href = url
      a.download = imageName()
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
      store.say('Image saved.')
    } catch (error) {
      console.error(error)
      store.say("The image couldn't be created. Try again.")
    }
  }

  const noScene = no3d ? "This needs 3D graphics, which this browser can't display." : null
  return (
    <div className={`app ${viewOnly ? 'view-only' : ''}`}>
      <header className="toolbar" role="group" aria-label="Tools">
        {!viewOnly && (
          <div className="group">
            <Button reason={canUndo ? null : 'Nothing to undo'} onClick={() => store.undo()}>Undo</Button>
            <Button reason={canRedo ? null : 'Nothing to redo'} onClick={() => store.redo()}>Redo</Button>
          </div>
        )}
        <div className="group" role="group" aria-label="Camera view">
          {PRESETS.map((p) => <Button key={p} reason={noScene} onClick={() => view.current?.setView(p)}>{p}</Button>)}
        </div>
        <div className="group">
          {!viewOnly && <Button className="toggle" aria-pressed={snapping} onClick={() => store.setSnapping(!snapping)}>Snapping</Button>}
          <Button className="toggle" aria-pressed={dimensions} onClick={() => store.setDimensions(!dimensions)}>Dimensions</Button>
        </div>
        <div className="group segmented" role="group" aria-label="Units">
          <Button aria-pressed={unit === 'cm'} aria-label="Centimeters" onClick={() => store.setUnit('cm')}>cm</Button>
          <Button aria-pressed={unit === 'in'} aria-label="Inches" onClick={() => store.setUnit('in')}>in</Button>
        </div>
        <div className="group last">
          <Button onClick={copyLink}>Copy link</Button>
          <Button reason={noScene} onClick={exportImage}>Export image</Button>
        </div>
      </header>
      {viewOnly && <p className="view-note">You can look around and measure here. To edit this layout, use a screen at least 1,024 pixels wide.</p>}
      {!viewOnly && <CatalogPanel store={store} focusScene={focusScene} />}
      <main className="stage">
        {no3d
          ? <p className="overlay center" role="alert">This browser can't display 3D graphics. Turn on hardware acceleration or try another browser.</p>
          : <div ref={host} className="scene" tabIndex={0} role="application"
              aria-label="3D desk. With a monitor selected, use the arrow keys, W and S to move it, and the square bracket keys to turn it. With nothing selected, the arrow keys turn the camera. Plus and minus zoom." />}
        {!no3d && !layout.monitors.length && <p className="overlay center">{viewOnly ? 'This layout has no monitors.' : 'Add a monitor from the list to start.'}</p>}
        {selected !== null && !no3d && !viewOnly && <p className="overlay hint"><kbd>W</kbd> back <kbd>S</kbd> forward</p>}
        <div className="messages" role="status" aria-live="polite">{message && <p key={message.key}>{message.text}</p>}</div>
        <WarningAnnouncer store={store} />
      </main>
      <SidePanel store={store} reveal={reveal} />
      <dialog ref={linkDialog} aria-labelledby="link-title">
        <h2 id="link-title">Copy this link</h2>
        <p>Your browser didn't allow copying automatically.</p>
        <input readOnly aria-label="Link" value={address} onFocus={(e) => e.target.select()} />
        <form method="dialog"><button className="button">Close</button></form>
      </dialog>
    </div>
  )
}
