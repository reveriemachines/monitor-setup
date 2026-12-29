import { Analytics } from '@vercel/analytics/react'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { loadCatalog } from './core/catalog'
import { ShareLink } from './state/share'
import { Store } from './state/store'
import { App } from './ui/App'
import './ui/style.css'

/** Set in vite.config.ts. True only for builds made on Vercel, the only host that serves the analytics script. */
declare const __ON_VERCEL__: boolean

/** The part of the address after # is the visitor's layout, so it is never sent. */
const withoutLayout = <T extends { url: string }>(event: T): T => ({ ...event, url: event.url.split('#')[0] })

type Load = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; store: Store; link: ShareLink }

async function start(): Promise<Load> {
  const response = await fetch(`${import.meta.env.BASE_URL}catalog.json`, { cache: 'no-cache' })
  if (!response.ok) throw new Error(`Catalog request failed: ${response.status}`)
  const { catalog, problems } = loadCatalog(await response.json())
  problems.forEach((p) => console.warn(`Catalog entry "${p.id}" was left out: ${p.reason}`))
  if (!catalog.size) throw new Error('The catalog has no valid monitors')
  const store = new Store(catalog)
  return { status: 'ready', store, link: new ShareLink(store) }
}

function Root() {
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const retry = () => {
    setLoad({ status: 'loading' })
    start().then(setLoad, (error) => {
      console.error(error)
      setLoad({ status: 'failed' })
    })
  }
  useEffect(retry, [])
  if (load.status === 'ready') return <App store={load.store} link={load.link} />
  if (load.status === 'loading') return <p className="loading" role="status">Loading monitors…</p>
  return (
    <div className="loading" role="alert">
      <p>The monitor catalog couldn't be loaded.</p>
      <button className="button primary" onClick={retry}>Try again</button>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <>
    <Root />
    {__ON_VERCEL__ && <Analytics beforeSend={withoutLayout} />}
  </>,
)
