import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { loadCatalog } from './core/catalog'
import { Store } from './state/store'
import { App } from './ui/App'
import './ui/style.css'

type Load = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; store: Store }

async function fetchStore(): Promise<Store> {
  const response = await fetch(`${import.meta.env.BASE_URL}catalog.json`, { cache: 'no-cache' })
  if (!response.ok) throw new Error(`Catalog request failed: ${response.status}`)
  const { catalog, problems } = loadCatalog(await response.json())
  problems.forEach((p) => console.warn(`Catalog entry "${p.id}" was left out: ${p.reason}`))
  if (!catalog.size) throw new Error('The catalog has no valid monitors')
  return new Store(catalog)
}

function Root() {
  const [load, setLoad] = useState<Load>({ status: 'loading' })
  const start = () => {
    setLoad({ status: 'loading' })
    fetchStore().then((store) => setLoad({ status: 'ready', store }), (error) => {
      console.error(error)
      setLoad({ status: 'failed' })
    })
  }
  useEffect(start, [])
  if (load.status === 'ready') return <App store={load.store} />
  if (load.status === 'loading') return <p className="loading" role="status">Loading monitors…</p>
  return (
    <div className="loading" role="alert">
      <p>The monitor catalog couldn't be loaded.</p>
      <button className="button primary" onClick={start}>Try again</button>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Root />)
