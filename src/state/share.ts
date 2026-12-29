import { decodeLayout, encodeLayout } from '../core/link'
import { emptyLayout } from '../core/placement'
import type { Layout } from '../core/types'
import type { Store } from './store'

const WRITE_DELAY = 500

/**
 * Keeps the address bar in step with the layout, and opens links. A link that loaded with problems stays in the
 * address bar until the user changes something.
 */
export class ShareLink {
  private written: string | null = null
  private timer = 0
  /** The layout the address bar stands for. */
  private layout: Layout

  constructor(private store: Store) {
    this.layout = store.get().layout
    this.open()
    window.addEventListener('hashchange', () => this.open())
    window.addEventListener('pagehide', () => this.flush())
    store.subscribe(() => {
      if (!this.timer && this.dirty()) this.timer = window.setTimeout(() => this.flush(), WRITE_DELAY)
    })
  }

  private dirty() { return this.store.get().layout !== this.layout }

  private open() {
    const hash = window.location.hash
    if (hash.length < 2 || hash === this.written) return
    const r = decodeLayout(this.store.catalog, hash)
    if (r.ok) this.store.load(r.layout)
    else this.store.load(emptyLayout())
    this.layout = this.store.get().layout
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
      this.written = hash
      this.layout = layout
    } catch {
      // Browsers limit how often the address can change. Try again shortly.
      this.timer = window.setTimeout(() => this.flush(), 1000)
    }
  }

  address() { this.flush(); return window.location.href }
}
