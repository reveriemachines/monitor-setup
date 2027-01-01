import { useCallback, useEffect, useRef, useState } from 'react'
import { ROOMS, type RoomId } from '../core/rooms'
import { PRESETS, SceneView } from '../scene/SceneView'
import type { ShareLink } from '../state/share'
import { useAppState, type Store } from '../state/store'
import { CatalogPanel } from './CatalogPanel'
import { Button, Menu } from './controls'
import { Icon } from './icons'
import { handleShortcut } from './shortcuts'
import { SidePanel } from './SidePanel'
import { WarningAnnouncer } from './Warnings'

const SMALL = '(max-width: 1023px)'
const MAC = /Mac|iPhone|iPad/.test(navigator.platform)
const COMMAND = MAC ? '⌘' : 'Ctrl '
const two = (n: number) => String(n).padStart(2, '0')
const imageName = (d = new Date()) => `monitor-layout-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}.png`

export function App({ store, link }: { store: Store; link: ShareLink }) {
  const { layout, selected, message, unit, canUndo, canRedo, snapping, dimensions, room, viewOnly } = useAppState(store)
  const host = useRef<HTMLDivElement>(null)
  const clear = useRef<HTMLDivElement>(null)
  const view = useRef<SceneView | null>(null)
  const linkDialog = useRef<HTMLDialogElement>(null)
  const [address, setAddress] = useState('')
  const [no3d, setNo3d] = useState(false)
  const reveal = useCallback((uids: number[]) => view.current?.reveal(uids), [])

  useEffect(() => {
    link.connect()
    return () => link.dispose()
  }, [link])

  useEffect(() => {
    const small = window.matchMedia(SMALL)
    const update = () => store.setViewOnly(small.matches)
    update()
    small.addEventListener('change', update)
    return () => small.removeEventListener('change', update)
  }, [store])

  useEffect(() => {
    try {
      view.current = new SceneView(host.current!, store, clear.current!)
    } catch (error) {
      console.error(error)
      setNo3d(true)
      return
    }
    if (import.meta.env.MODE !== 'production') Object.assign(window, { __app: { store, view: view.current } })
    return () => {
      if (import.meta.env.MODE !== 'production') Reflect.deleteProperty(window, '__app')
      view.current?.dispose()
      view.current = null
    }
  }, [store])

  // After using a button, slider or menu with the mouse, focus goes back to the scene so movement keys work right away.
  // Keyboard users keep their place.
  useEffect(() => {
    let control: Element | null = null
    const release = () => {
      if (control && !linkDialog.current?.open) host.current?.focus({ preventScroll: true })
      control = null
    }
    const onDown = (e: PointerEvent) => { control = (e.target as Element).closest('.app button, .app input[type=range], .app select') }
    // A slider can be let go anywhere, so it ends on pointerup. Buttons end on click, after their own action.
    const onUp = () => { if (control?.tagName === 'INPUT') release() }
    const onClick = () => { if (control?.tagName === 'BUTTON' && !control.matches('[popovertarget], [data-keeps-focus]')) release() }
    const onChange = (e: Event) => { if (control === e.target && control?.tagName === 'SELECT') release() }
    const onKey = () => { control = null }
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('click', onClick)
    window.addEventListener('change', onChange)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('click', onClick)
      window.removeEventListener('change', onChange)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [])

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
    // Counts from the second frame, when the message has been drawn. A slow first drawing would use up its time.
    let timer = 0
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        timer = window.setTimeout(() => store.dismissMessage(message.key), Math.max(5000, message.text.length * 90))
      })
    })
    return () => { cancelAnimationFrame(frame); clearTimeout(timer) }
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
            <Button className="tool" aria-label="Undo" tip={['Undo', `${COMMAND}Z`]} reason={canUndo ? null : 'Nothing to undo'} onClick={() => store.undo()}><Icon name="undo" /></Button>
            <Button className="tool" aria-label="Redo" tip={['Redo', MAC ? '⇧⌘Z' : 'Ctrl Shift Z']} reason={canRedo ? null : 'Nothing to redo'} onClick={() => store.redo()}><Icon name="redo" /></Button>
          </div>
        )}
        <Menu label="View" icon={<Icon name="camera" />} items={PRESETS.map((p) => ({ name: p, reason: noScene, onClick: () => view.current?.setView(p) }))} />
        <div className="group">
          {!viewOnly && <Button className="tool" aria-label="Snapping" tip={['Snapping']} aria-pressed={snapping} onClick={() => store.setSnapping(!snapping)}><Icon name="snap" /></Button>}
          <Button className="tool" aria-label="Dimensions" tip={['Dimensions']} aria-pressed={dimensions} onClick={() => store.setDimensions(!dimensions)}><Icon name="ruler" /></Button>
        </div>
        <label className="room"><span className="sr-only">Room</span><Icon name="room" />
          <select className="field" value={room} onChange={(e) => store.setRoom(e.target.value as RoomId)}>
            {ROOMS.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </label>
        <div className="segmented" role="group" aria-label="Units">
          <Button aria-pressed={unit === 'cm'} aria-label="Centimeters" onClick={() => store.setUnit('cm')}>cm</Button>
          <Button aria-pressed={unit === 'in'} aria-label="Inches" onClick={() => store.setUnit('in')}>in</Button>
        </div>
        <div className="group last">
          <Button className="tool" aria-label="Copy link" tip={['Copy link']} onClick={copyLink}><Icon name="link" /></Button>
          <Button className="primary" aria-label="Export image" tip={['Export image']} reason={noScene} onClick={exportImage}>Export</Button>
        </div>
      </header>
      {viewOnly && <p className="view-note">You can look around and measure here. To edit this layout, use a screen at least 1,024 pixels wide.</p>}
      {!viewOnly && <CatalogPanel store={store} />}
      <main className="stage">
        {!no3d &&
          <div ref={host} className="scene" tabIndex={0} role="application"
              aria-label="3D desk. With a monitor selected, use the arrow keys, W and S to move it, and the square bracket keys to turn it. With nothing selected, the arrow keys turn the camera. Plus and minus zoom." />}
        {/* The part of the window no panel covers. */}
        <div ref={clear} className="clear">
        {no3d && <p className="overlay center" role="alert">This browser can't display 3D graphics. Turn on hardware acceleration or try another browser.</p>}
        {!no3d && !layout.monitors.length && <p className="overlay center">{viewOnly ? 'This layout has no monitors.' : 'Add a monitor from the list to start.'}</p>}
        {selected !== null && !no3d && !viewOnly && <p className="overlay hint"><kbd>W</kbd> back <kbd>S</kbd> forward</p>}
        <div className="messages" role="status" aria-live="polite">{message && <p key={message.key}>{message.text}</p>}</div>
        </div>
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
