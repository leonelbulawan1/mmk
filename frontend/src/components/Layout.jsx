import { Suspense, useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth'
import { PendingReportBanner } from './Executor'
import { ConfirmDialog, TopProgress } from './ui'
import NavIcon from './NavIcon'
import { ChatProvider } from '../pages/Assistant'

// Sidebar sections: [heading, [[path, label, icon], …]]. A null heading has no label.
const OWNER_NAV = [
  [null, [['/dashboard', 'Dashboard', 'dashboard'], ['/entries', 'Entry', 'entries']]],
  ['Legacy', [['/beneficiaries', 'Beneficiaries', 'people'], ['/policy', 'Legacy policy', 'policy']]],
  ['Account', [['/settings', 'Settings', 'settings']]],
]
const BENEFICIARY_NAV = [
  [null, [['/home', 'Home', 'home'], ['/letters', 'Letters', 'letters']]],
  ['Account', [['/settings', 'Settings', 'settings']]],
]

// tone="panel" is for the sage panel (dark letters); the default is for the dark page.
export function Logo({ className = '', tone = 'page' }) {
  return (
    <Link to="/" className={`flex items-center gap-2.5 ${className}`}>
      <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-9 w-9" />
      <span className={`text-2xl font-extrabold tracking-[0.06em] ${tone === 'panel' ? 'text-moss-900' : 'text-ink-700'}`}>MMK</span>
    </Link>
  )
}

// The serif line on the sage panel changes with the page, as in the prototype's screens.
const TAGLINES = [
  ['/entries/new?kind=letter', 'For someone you love.', 'Words to hold onto. For a day still to come.'],
  ['/entries/new', 'Let the day find its words.', 'Keep it as it happened. Keep it as you remember.'],
  ['/entries', 'Your days. Your words.', 'Every small moment has a place here.'],
  ['/policy', 'Your story. Your terms.', 'Choose what to share, and when to share it.'],
  ['/beneficiaries', 'A private space.', 'Some stories are shared. Some are kept close.'],
  ['/letters', 'Words to hold onto.', 'From the heart.'],
  ['/settings', 'Held with care.', 'Every story has its boundaries.'],
  ['/review', 'In its own time.', 'Return when it is ready.'],
  ['/home', 'A voice. Still close.', 'Start with a question. Return to a memory.'],
  ['/', 'A space. All your own.', 'Leave the noise outside. Let the day find its words.'],
]
export const taglineFor = (path) => TAGLINES.find(([p]) => path === p || path.startsWith(p)) || TAGLINES[TAGLINES.length - 1]

export function Tagline({ path, className = '' }) {
  const [, line, small] = taglineFor(path)
  return (
    <div className={className}>
      <p className="font-serif text-[30px] leading-[1.18] text-moss-800">{line}</p>
      <p className="mt-4 text-xs leading-relaxed text-moss-600">{small}</p>
    </div>
  )
}

export function PanelFoot({ className = '' }) {
  return (
    <div className={className}>
      <div className="h-px bg-moss-400" />
      <p className="mt-3 font-mono text-[9px] leading-[14px] tracking-[0.06em] text-moss-600">YOUR LIFE,<br />IN YOUR WORDS.</p>
    </div>
  )
}

export default function Layout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const [open, setOpen] = useState(false)
  useEffect(() => { setOpen(false) }, [pathname])  // any move to another page closes the side menu
  // While the side menu is open: the page behind stays still, and Escape closes it.
  useEffect(() => {
    if (!open) return undefined
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('keydown', onKey)
    return () => { document.body.style.overflow = before; document.removeEventListener('keydown', onKey) }
  }, [open])
  const [compact, setCompact] = useState(() => { try { return localStorage.getItem('mmk.sidebar') === 'compact' } catch { return false } })
  const [confirmOut, setConfirmOut] = useState(false)
  const toggleCompact = () => setCompact((c) => { try { localStorage.setItem('mmk.sidebar', c ? 'full' : 'compact') } catch { /* private mode */ } return !c })
  const signOut = () => { setConfirmOut(false); logout(); navigate('/login') }
  const nav = user?.role === 'owner'
    ? (user.is_reviewer ? [...OWNER_NAV.slice(0, 2), ['Account', [['/review', 'Review reports', 'access'], ...OWNER_NAV[2][1]]]] : OWNER_NAV)
    : BENEFICIARY_NAV
  const sealed = user?.role === 'owner' ? user?.death_triggered_at : user?.owner?.death_triggered

  const link = (small) => ([to, label, icon]) => (
    <NavLink key={to} to={to} onClick={() => setOpen(false)} title={small ? label : undefined}
      className={({ isActive }) => `group relative flex min-h-[38px] items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition ${small ? 'justify-center' : ''} ${isActive ? 'bg-cream-100 text-moss-200' : 'text-moss-800 hover:bg-moss-300/70 hover:text-moss-900'}`}>
      {({ isActive }) => <>
        <NavIcon name={icon} />
        <span className={small ? 'sr-only' : ''}>{label}</span>
        {isActive && <span className="sr-only"> (current page)</span>}
        {small && <span aria-hidden="true" className="pointer-events-none absolute left-full z-40 ml-3 hidden whitespace-nowrap rounded-lg bg-cream-100 px-2.5 py-1 text-xs text-moss-200 shadow-pop group-hover:block group-focus-visible:block">{label}</span>}
      </>}
    </NavLink>
  )
  const links = (small) => (
    <nav className="flex flex-col gap-5" aria-label="Main">
      {nav.map(([heading, items], i) => (
        <div key={heading || i} className="flex flex-col gap-1">
          {heading && (small
            ? <span aria-hidden className="mx-auto mb-1 h-px w-8 bg-moss-400" />
            : <p className="mb-1 px-3 font-mono text-[10px] uppercase tracking-[0.1em] text-moss-600">{heading}</p>)}
          {items.map(link(small))}
        </div>
      ))}
    </nav>
  )

  // Square like the logo (same corner ratio and colours), with the first letter of the name.
  const initial = (user?.first_name || user?.display_name || '?').slice(0, 1).toUpperCase()
  const footer = (
    <div className="flex items-center gap-3 border-t border-moss-400 pt-4">
      <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[23%] bg-cream-100 text-sm font-semibold text-moss-200">{initial}</span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-moss-900">{user?.display_name}</p>
        <p className="truncate text-xs text-moss-600">{user?.role === 'owner' ? 'Diary owner' : `Beneficiary of ${user?.owner?.display_name || ''}`}</p>
      </div>
      <button className="btn-ghost btn-icon text-moss-700 hover:bg-moss-300/70 hover:text-moss-900" onClick={() => setConfirmOut(true)} aria-label="Sign out" title="Sign out"><NavIcon name="signout" size={18} /></button>
    </div>
  )
  const compactFooter = (
    <div className="flex flex-col items-center gap-1 border-t border-moss-400 pt-4">
      <span className="flex h-9 w-9 items-center justify-center rounded-[23%] bg-cream-100 text-sm font-semibold text-moss-200" title={user?.display_name}>{initial}</span>
      <button className="btn-ghost btn-icon text-moss-700 hover:bg-moss-300/70 hover:text-moss-900" onClick={() => setConfirmOut(true)} aria-label="Sign out" title="Sign out"><NavIcon name="signout" /></button>
    </div>
  )

  return (
    <div className="min-h-screen lg:flex">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-moss-200 focus:px-4 focus:py-2 focus:text-moss-900">Skip to main content</a>
      <aside className={`sticky top-0 hidden h-screen shrink-0 flex-col justify-between bg-moss-200 transition-[width] lg:flex ${compact ? 'w-20 px-3 py-5' : 'w-64 p-5'}`}>
        <div className="min-h-0 space-y-8 overflow-y-auto">
          <div className={`flex items-center ${compact ? 'flex-col gap-3' : 'justify-between'}`}>
            {compact
              ? <Link to="/" aria-label="MMK home"><img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-9 w-9" /></Link>
              : <Logo tone="panel" />}
            <button className="btn-ghost btn-icon h-9 w-9 text-moss-700 hover:bg-moss-300/70 hover:text-moss-900" onClick={toggleCompact}
              aria-label={compact ? 'Expand sidebar' : 'Collapse sidebar'} title={compact ? 'Expand sidebar' : 'Collapse sidebar'} aria-pressed={compact}>
              <NavIcon name={compact ? 'expand' : 'collapse'} />
            </button>
          </div>
          {links(compact)}
          {!compact && <Tagline path={pathname + (new URLSearchParams(search).get('kind') === 'letter' ? '?kind=letter' : '')} className="px-1 pt-2 [@media(max-height:780px)]:hidden" />}
        </div>
        <div className="space-y-5">
          {!compact && <PanelFoot className="px-1 [@media(max-height:680px)]:hidden" />}
          {compact ? compactFooter : footer}
        </div>
      </aside>

      <div className="flex items-center justify-between border-b border-cream-300 bg-cream-50/90 px-4 py-3 backdrop-blur lg:hidden">
        <Logo />
        <button className="btn-ghost px-3" aria-expanded={open} aria-controls="side-menu" aria-label="Menu" onClick={() => setOpen(true)}><NavIcon name="menu" size={22} /></button>
      </div>
      {/* On phones and tablets the menu is the sage panel sliding in from the right. */}
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-ink-800/60 fade-in" onClick={() => setOpen(false)} />
          <nav id="side-menu" className="drawer-in absolute inset-y-0 right-0 flex w-[82%] max-w-xs flex-col bg-moss-200 px-4 pb-5 pt-4 shadow-pop">
            <div className="flex items-center justify-between">
              <Logo tone="panel" />
              <button className="btn-ghost btn-icon text-moss-700 hover:bg-moss-300/70 hover:text-moss-900" onClick={() => setOpen(false)} aria-label="Close menu"><NavIcon name="close" size={22} /></button>
            </div>
            <div className="mt-6 min-h-0 flex-1 overflow-y-auto overscroll-contain">{links(false)}</div>
            <div className="pt-4">{footer}</div>
          </nav>
        </div>
      )}

      <ConfirmDialog open={confirmOut} title="Sign out?" confirmLabel="Sign out" onConfirm={signOut} onCancel={() => setConfirmOut(false)}>
        Are you sure you want to sign out? You will need to sign in again to continue.
      </ConfirmDialog>
      <main id="main" className="min-w-0 flex-1">
        <PendingReportBanner />
        {sealed && (
          <div className="border-b border-moss-400/30 bg-[#2A2F24] px-6 py-2 text-center text-sm text-bark-600">
            {user?.role === 'owner'
              ? 'Vault sealed.'
              : 'This diary is sealed.'}
          </div>
        )}
        <div className="px-3 pb-24 pt-3 sm:px-4 lg:px-5"><ChatProvider><Suspense fallback={<TopProgress />}><Outlet /></Suspense></ChatProvider></div>
      </main>
    </div>
  )
}
