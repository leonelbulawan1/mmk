import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, MemoryRouter, useLocation } from 'react-router-dom'
import App from './App'
import { AuthProvider } from './auth'
import { ToastProvider } from './components/ui'
// The prototype's three typefaces, bundled so the app needs no font service (Latin only, to keep it small).
import '@fontsource/manrope/latin-400.css'
import '@fontsource/manrope/latin-500.css'
import '@fontsource/manrope/latin-600.css'
import '@fontsource/manrope/latin-700.css'
import '@fontsource/bodoni-moda/latin-400.css'
import '@fontsource/ibm-plex-mono/latin-400.css'
import './index.css'

// VITE_WEB_RUNTIME=1 builds the self-contained browser edition (backend runs in the page).
const WEB = import.meta.env.VITE_WEB_RUNTIME === '1'
const root = createRoot(document.getElementById('root'))

function RememberPath() {
  const loc = useLocation()
  useEffect(() => { try { sessionStorage.setItem('alaala.path', loc.pathname + loc.search) } catch { /* ignore */ } }, [loc])
  return null
}

function Shell({ children }) {
  if (!WEB) return <BrowserRouter>{children}</BrowserRouter>
  let start = '/'
  try { start = sessionStorage.getItem('alaala.path') || '/' } catch { /* ignore */ }
  return <MemoryRouter initialEntries={[start]}><RememberPath />{children}</MemoryRouter>
}

function Loading({ step, pct, error }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center px-6 text-center" role="status" aria-live="polite">
      <img src="./favicon.svg" alt="" className="h-14 w-14" />
      <h1 className="mt-4 text-3xl font-extrabold tracking-[0.08em] text-ink-700">MMK</h1>
      {error ? (
        <div className="mt-8 w-72 fade-in">
          <p className="text-sm font-medium text-ink-700">Couldn’t start</p>
          <p className="mt-1 break-words text-xs text-ink-400">{error}</p>
          <button className="btn-primary btn-sm mt-5" onClick={() => location.reload()}>Try again</button>
        </div>
      ) : (
        <div className="mt-8 w-72">
          <div className="h-1 overflow-hidden rounded-full bg-cream-300" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label="Loading">
            <div className="h-full rounded-full bg-gold-500 transition-[width] duration-500 ease-out" style={{ width: `${pct}%` }} />
          </div>
          <div className="mt-3 flex justify-between text-xs text-ink-400">
            <span>{step}</span>
            <span className="tabular-nums">{pct}%</span>
          </div>
        </div>
      )}
    </div>
  )
}

function DemoBar() {
  const [open, setOpen] = useState(false)
  return (
    <div className="fixed bottom-3 right-3 z-50 text-xs">
      {open && (
        <div className="card mb-2 w-72 p-4 text-left fade-in">
          <p className="font-medium text-ink-700">Browser demo</p>
          <p className="mt-1 text-ink-400">Everything runs in this tab and is saved only in this browser. All people are fictional.</p>
          <p className="mt-2 text-ink-500">Password for every account: <code>alaala2026</code></p>
          <ul className="mt-1 space-y-0.5 text-ink-500">
            <li>Owner: elena@example.com</li>
            <li>Beneficiaries: maria@ · jose@ · lina@example.com</li>
          </ul>
          <button className="btn-secondary btn-sm mt-3 w-full" onClick={async () => { const m = await import('./webRuntime'); m.resetDemo() }}>
            Reset demo data
          </button>
        </div>
      )}
      <button onClick={() => setOpen((o) => !o)} className="rounded-full bg-moss-200 px-3 py-1.5 text-moss-900 shadow-paper">
        {open ? 'Close' : 'Demo · accounts'}
      </button>
    </div>
  )
}

const app = (
  <StrictMode>
    <Shell>
      <AuthProvider>
        <ToastProvider>
          <App />
          {WEB && <DemoBar />}
        </ToastProvider>
      </AuthProvider>
    </Shell>
  </StrictMode>
)

if (WEB) {
  root.render(<Loading step="Preparing" pct={3} />)
  import('./webRuntime')
    .then((m) => m.boot((step, pct) => root.render(<Loading step={step} pct={pct} />)))
    .then(() => root.render(app))
    .catch((e) => root.render(<Loading error={e?.message || String(e)} />))
} else {
  root.render(app)
}
