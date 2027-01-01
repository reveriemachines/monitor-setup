import { decodeLayout, encodeLayout } from '../core/link'
import { emptyLayout, sameLayout } from '../core/placement'
import type { Layout } from '../core/types'
import type { Store } from './store'

const WRITE_DELAY = 500

/**
 * Keeps the address bar in step with the layout, and opens links. A link that loaded with problems stays in the
 * address bar until the user changes something.
 */
export class ShareLink {
  private timer = 0
  private unsubscribe?: () => void
  private onHash = () => this.open()
  private onHide = () => this.flush()
  /** The layout the address bar stands for. */
  private layout: Layout

  constructor(private store: Store) {
    this.layout = store.get().layout
    if (window.location.hash) this.open()
  }

  connect() {
    if (this.unsubscribe) return
    window.addEventListener('hashchange', this.onHash)
    window.addEventListener('pagehide', this.onHide)
    this.unsubscribe = this.store.subscribe(() => {
      if (!this.timer && this.dirty()) this.timer = window.setTimeout(() => this.flush(), WRITE_DELAY)
    })
  }

  dispose() {
    window.removeEventListener('hashchange', this.onHash)
    window.removeEventListener('pagehide', this.onHide)
    this.unsubscribe?.()
    this.unsubscribe = undefined
    clearTimeout(this.timer)
    this.timer = 0
  }

  private dirty() { return !sameLayout(this.store.get().layout, this.layout) }

  private open() {
    const hash = window.location.hash
    // replaceState doesn't emit hashchange. Even a previously written hash is navigation.
    const r = hash ? decodeLayout(this.store.catalog, hash) : null
    this.layout = r?.ok ? r.layout : emptyLayout()
    this.store.load(this.layout)
    if (!r) return
    const text = r.ok ? r.notes.join(' ') : r.reason
    if (text) this.store.say(text)
  }

  /** Writes the current layout to the address bar without adding a history entry. */
  flush() {
    clearTimeout(this.timer)
    this.timer = 0
    if (!this.dirty()) return
    const layout = this.store.get().layout
    const hash = `#${encodeLayout(layout)}`
    try {
      window.history.replaceState(null, '', hash)
      this.layout = layout
    } catch {
      // Browsers limit how often the address can change. Try again shortly.
      this.timer = window.setTimeout(() => this.flush(), 1000)
    }
  }

  address() { this.flush(); return window.location.href }
}
