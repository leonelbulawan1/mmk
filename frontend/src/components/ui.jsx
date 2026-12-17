import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { FieldMessage } from './icons'
import { Icon } from './NavIcon'

// Title of a page: name, one short line about it, and the page's main actions on the right.
export function PageHeader({ eyebrow, title, subtitle, actions, meta, inline = false }) {
  // inline (Home): on phones the greeting and name share one line with the actions at the right, the subtitle below;
  // from sm up it looks like every other header (eyebrow above the title, actions at the bottom right).
  if (inline) return (
    <header className="relative z-20 mb-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 border-b border-cream-300 pb-3 sm:items-end sm:gap-y-0 fade-in">
      <div className="col-start-1 row-start-1 truncate leading-tight">
        {eyebrow && <span className="text-base text-ink-400 sm:mb-1 sm:block sm:text-sm">{eyebrow} </span>}
        <h1 className="inline text-xl font-semibold leading-tight sm:block sm:text-3xl">{title}</h1>
      </div>
      {actions && <div className="col-start-2 row-start-1 flex shrink-0 gap-2 sm:row-span-2 sm:self-end">{actions}</div>}
      {subtitle && <p className="col-span-2 row-start-2 max-w-3xl text-sm leading-relaxed text-ink-500 sm:col-span-1 sm:mt-1.5">{subtitle}</p>}
    </header>
  )
  return (
    <header className="relative z-20 mb-4 flex flex-col gap-3 border-b border-cream-300 pb-3 sm:flex-row sm:items-end sm:justify-between fade-in">
      <div className="min-w-0">
        {eyebrow && <div className="mb-1 text-sm text-ink-400">{eyebrow}</div>}
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-semibold leading-tight">{title}</h1>
          {meta}
        </div>
        {subtitle && <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-ink-500">{subtitle}</p>}
      </div>
      {/* Phones: the header's buttons fill the row in equal columns (.btn-row); from sm up, at their own width. */}
      {actions && <div className="btn-row shrink-0 sm:gap-2">{actions}</div>}
    </header>
  )
}

// A titled card: heading row (title, short description, actions) above the content.
export function Section({ title, description, actions, children, footer, className = '', bodyClassName = 'p-4', id }) {
  return (
    <section id={id} className={`card scroll-mt-8 p-0 fade-in ${className}`} aria-labelledby={id && `${id}-h`}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-t-lg border-b border-cream-300 bg-cream-100/60 px-4 py-3">
          <div className="min-w-0">
            {title && (typeof title === 'string' ? <h2 id={id && `${id}-h`} className="text-lg font-medium">{title}</h2> : title)}
            {description && <p className="mt-0.5 text-sm text-ink-400">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={bodyClassName}>{children}</div>
      {footer && <div className="border-t border-cream-300 p-4">{footer}</div>}
    </section>
  )
}

export function Card({ className = '', children, ...rest }) {
  return <div className={`card p-4 fade-in ${className}`} {...rest}>{children}</div>
}

export function Field({ label, hint, error, children }) {
  return (
    <label className="block">
      {label && <span className="label">{label}</span>}
      {children}
      {hint && !error && <span className="mt-1.5 block text-xs text-ink-400">{hint}</span>}
      <FieldMessage error={error} />
    </label>
  )
}

const AlertIcon = ({ kind }) => (
  <Icon name={{ success: 'check-circle', info: 'info', warn: 'warning' }[kind] || 'error'} size={18} className="mt-px" />
)

export function Alert({ kind = 'error', children, onClose }) {
  if (!children) return null
  const styles = {
    error: 'bg-rose-100 text-rose-600 border-rose-600/20',
    success: 'bg-sage-100 text-sage-600 border-sage-600/20',
    info: 'bg-cream-200 text-ink-600 border-cream-300',
    warn: 'bg-[#2A2F24] text-bark-600 border-gold-500/30',
  }
  return (
    <div role={kind === 'error' ? 'alert' : 'status'} className={`flex items-start justify-between gap-3 rounded-lg border p-4 text-sm ${styles[kind]}`}>
      <div className="flex items-start gap-2.5"><AlertIcon kind={kind} /><div>{children}</div></div>
      {onClose && <button onClick={onClose} className="mt-0.5 opacity-60 hover:opacity-100" aria-label="Dismiss"><Icon name="close" size={14} /></button>}
    </div>
  )
}

// Loading. Page loads show placeholders shaped like the page (variant "page", "list" or "text");
// short waits inside a section show a small ring. After a few seconds a quiet line says the
// server is still answering (the free server sleeps when idle).
export function Skeleton({ className = '' }) {
  return <span aria-hidden className={`skeleton block ${className}`} />
}

function useSlow(ms = 6000) {
  const [slow, setSlow] = useState(false)
  useEffect(() => { const t = setTimeout(() => setSlow(true), ms); return () => clearTimeout(t) }, [ms])
  return slow
}

function SlowNote({ show }) {
  return show ? <p className="pt-3 text-xs text-ink-400 fade-in">Still loading…</p> : null
}

export function Spinner({ label = 'Loading', variant = 'ring', rows = 4 }) {
  const slow = useSlow()
  const status = { role: 'status', 'aria-live': 'polite', 'aria-busy': true }
  if (variant === 'page') {
    return (
      <div {...status} className="fade-in">
        <span className="sr-only">{label}</span>
        <Skeleton className="h-8 w-56" />
        <Skeleton className="mt-3 h-4 w-80 max-w-full" />
        <div className="mt-8 grid gap-4 sm:grid-cols-3">
          {[0, 1, 2].map((i) => <div key={i} className="card p-5"><Skeleton className="h-4 w-24" /><Skeleton className="mt-4 h-7 w-16" /></div>)}
        </div>
        <div className="card mt-6 space-y-4 p-6">
          {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className={`h-4 ${['w-full', 'w-11/12', 'w-4/5', 'w-2/3'][i % 4]}`} />)}
        </div>
        <SlowNote show={slow} />
      </div>
    )
  }
  if (variant === 'list') {
    return (
      <div {...status} className="fade-in">
        <span className="sr-only">{label}</span>
        <div className="space-y-3">
          {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="card flex items-start gap-4 p-5">
              <Skeleton className="h-11 w-11 shrink-0" />
              <div className="min-w-0 flex-1">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="mt-3 h-3.5 w-full" />
                <Skeleton className="mt-2 h-3.5 w-3/4" />
              </div>
            </div>
          ))}
        </div>
        <SlowNote show={slow} />
      </div>
    )
  }
  if (variant === 'text') {
    return (
      <div {...status} className="fade-in py-2">
        <span className="sr-only">{label}</span>
        <Skeleton className="h-6 w-1/2" />
        <Skeleton className="mt-2 h-3.5 w-40" />
        <div className="mt-6 space-y-3">
          {Array.from({ length: rows + 2 }, (_, i) => <Skeleton key={i} className={`h-3.5 ${i === rows + 1 ? 'w-2/5' : ['w-full', 'w-11/12', 'w-full', 'w-5/6'][i % 4]}`} />)}
        </div>
        <SlowNote show={slow} />
      </div>
    )
  }
  return (
    <div {...status} className="flex flex-col items-center justify-center gap-3 py-12 text-ink-400 fade-in">
      <span aria-hidden className="spinner-ring h-6 w-6" />
      <span className="text-sm">{label}</span>
      {slow && <span className="text-xs">Still loading…</span>}
    </div>
  )
}

// The whole-window wait before the app is ready (sign-in check, first code download).
export function Splash() {
  const slow = useSlow()
  return (
    <div role="status" aria-live="polite" aria-busy className="flex min-h-screen flex-col items-center justify-center fade-in">
      <span className="sr-only">Loading</span>
      <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" className="h-14 w-14" />
      <span aria-hidden className="spinner-ring mt-6 h-5 w-5" />
      <p className={`mt-4 h-4 text-xs text-ink-400 ${slow ? 'fade-in' : 'invisible'}`}>Still loading…</p>
    </div>
  )
}

export function TopProgress() {
  return <div className="top-progress" role="progressbar" aria-label="Loading" />
}

// Short confirmations ("Profile saved."), shown in the corner and gone after a few seconds.
const ToastContext = createContext(() => {})
export const useToast = () => useContext(ToastContext)

export function ToastProvider({ children }) {
  const [items, setItems] = useState([])
  const remove = useCallback((id) => setItems((xs) => xs.filter((x) => x.id !== id)), [])
  const show = useCallback((text, kind = 'success') => {
    const id = Date.now() + Math.random()
    setItems((xs) => [...xs.slice(-2), { id, text, kind }])
    setTimeout(() => remove(id), kind === 'error' ? 7000 : 4000)
  }, [remove])
  const tone = { success: 'border-sage-600/25 text-sage-600', error: 'border-rose-600/25 text-rose-600', info: 'border-cream-300 text-ink-600' }
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div className="pointer-events-none fixed inset-x-3 bottom-3 z-[60] flex flex-col items-center gap-2 sm:inset-x-auto sm:right-5 sm:bottom-5 sm:items-end" aria-live="polite" role="status">
        {items.map((t) => (
          <div key={t.id} className={`pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-lg border bg-cream-50 px-3 py-2.5 text-sm font-medium shadow-pop fade-in ${tone[t.kind] || tone.info}`}>
            <Icon name={t.kind === 'error' ? 'error' : 'check-circle'} size={18} className="mt-px" />
            <span className="flex-1 text-ink-700">{t.text}</span>
            <button type="button" onClick={() => remove(t.id)} aria-label="Dismiss" className="-mr-1 mt-0.5 text-ink-400 hover:text-ink-700"><Icon name="close" size={14} /></button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

// Below lg, stretch an element down to 12px above the bottom of the screen (the page's own bottom
// padding), so a short page leaves no empty strip under its last card. Returns [ref, style].
export function useFillToBottom(deps = []) {
  const ref = useRef(null)
  const [min, setMin] = useState(undefined)
  useEffect(() => {
    const fit = () => {
      const el = ref.current
      if (!el || window.innerWidth >= 1024) return setMin(undefined)
      const top = el.getBoundingClientRect().top + window.scrollY
      setMin(Math.max(0, Math.floor(document.documentElement.clientHeight - top - 12)))
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, deps) // eslint-disable-line react-hooks/exhaustive-deps
  return [ref, min ? { minHeight: min } : undefined]
}

// fill: the empty card is the page's last block; on phones it reaches the bottom with its text centred.
export function Empty({ title, children, action, fill = false }) {
  const [ref, style] = useFillToBottom([fill, title])
  return (
    <div ref={fill ? ref : undefined} style={fill ? style : undefined}
      className="flex flex-col justify-center rounded-2xl border border-dashed border-cream-300 bg-cream-50/60 px-6 py-12 text-center">
      <p className="text-lg font-semibold text-ink-600">{title}</p>
      {children && <p className="mx-auto mt-2 max-w-md text-sm text-ink-400">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

const LEVEL_STYLE = {
  none: 'bg-cream-200 text-ink-400',
  existence: 'bg-[#272838] text-[#BDB3E3]',
  summary: 'bg-[#2A2F24] text-bark-600',
  verbatim: 'bg-sage-100 text-sage-600',
}
const LEVEL_LABEL = { none: 'Hidden', existence: 'Exists only', summary: 'Summary', verbatim: 'Full text' }

export function LevelBadge({ level }) {
  return <span className={`inline-flex rounded-lg px-2.5 py-0.5 text-xs font-medium ${LEVEL_STYLE[level] || LEVEL_STYLE.none}`}>{LEVEL_LABEL[level] || level}</span>
}

export function Tag({ children, tone = 'cream' }) {
  const tones = { cream: 'bg-cream-200 text-ink-500', ink: 'bg-moss-200 text-moss-900', bark: 'bg-bark-500/10 text-bark-600' }
  return <span className={`inline-flex items-center rounded-lg px-2.5 py-0.5 text-xs ${tones[tone]}`}>{children}</span>
}

export function Hash({ value, n = 10 }) {
  const [copied, setCopied] = useState(false)
  useEffect(() => { if (copied) { const t = setTimeout(() => setCopied(false), 1200); return () => clearTimeout(t) } }, [copied])
  if (!value) return null
  return (
    <button type="button" title={value} onClick={() => { navigator.clipboard?.writeText(value); setCopied(true) }}
      className="font-mono text-xs text-ink-400 hover:text-ink-700">
      {copied ? 'copied' : `${value.slice(0, n)}…`}
    </button>
  )
}

export function useAsync(fn, deps = []) {
  const [state, setState] = useState({ data: null, error: null, loading: true })
  const run = async () => {
    setState((s) => ({ ...s, loading: true, error: null }))
    try { setState({ data: await fn(), error: null, loading: false }) }
    catch (e) { setState({ data: null, error: e.message, errorStatus: e.status, errorDetail: e.detail, loading: false }) }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { run() }, deps)
  return { ...state, reload: run, setData: (data) => setState((s) => ({ ...s, data })) }
}

/** "Letter" marker (replaces the ✉ emoji). With `to`, reads "Letter to <name>". */
export function LetterBadge({ to, className = '' }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-lg bg-moss-200 px-2.5 py-0.5 text-xs font-medium text-moss-900 ${className}`}>
      <Icon name="letters" size={13} />
      {to ? <>Letter to {to}</> : 'Letter'}
    </span>
  )
}

/** Required by the project rules: letters and the legacy policy are personal wishes, not a legal will. */
export function LegalDisclaimer({ compact = false, className = '' }) {
  return (
    <div role="note" className={`flex gap-2.5 rounded-xl border border-cream-300 bg-cream-100 px-3.5 py-3 text-xs leading-relaxed text-ink-500 ${className}`}>
      <Icon name="info" size={16} className="mt-0.5 text-bark-500" />
      <p>
        <b className="font-semibold text-ink-600">Not a legal will.</b>{' '}
        {compact
          ? 'This letter is a personal message. It has no legal effect.'
          : 'Letters and the legacy policy in MMK are personal messages and wishes. They are not a will and have no legal effect on property or inheritance. Philippine law has formal requirements for wills; for those, consult a lawyer. MMK does not give legal advice.'}
      </p>
    </div>
  )
}

/**
 * Accessible modal dialog: role="dialog", aria-modal, Escape closes, focus moves into it on open and
 * returns to where it was on close, Tab stays inside. Fits small screens (scrolls inside).
 */
export function Dialog({ open, title, onClose, children, footer, wide = false, eyebrow, meta, closeButton = false, size, icon }) {
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const before = document.activeElement
    const node = ref.current
    const focusables = () => [...node.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
      .filter((el) => !el.disabled)
    ;(node.querySelector('[data-autofocus]') || focusables()[0] || node).focus()
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); onClose?.() }
      if (e.key === 'Tab') {
        const f = focusables(); if (!f.length) return
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus() }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus() }
      }
    }
    document.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; before?.focus?.() }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink-800/50 p-0 sm:items-center sm:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.() }}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="dialog-title" tabIndex={-1}
        className={`flex max-h-[92vh] w-full flex-col rounded-t-3xl border border-cream-300 shadow-pop sm:rounded-3xl ${icon ? 'bg-cream-100' : 'bg-cream-50'} ${size === 'xl' ? 'sm:max-w-5xl' : wide ? 'sm:max-w-3xl' : 'sm:max-w-md'}`}>
        {icon ? (
          /* Same header as the writing window (New diary / New letter). */
          <div className="flex items-center gap-2.5 border-b border-cream-300 p-4">
            <span className="text-bark-500">{icon}</span>
            <h2 id="dialog-title" className="text-xl font-medium">{title}</h2>
          </div>
        ) : eyebrow || meta || closeButton ? (
          <div className="flex items-start justify-between gap-4 border-b border-cream-300 p-4 sm:px-6">
            <div className="min-w-0">
              {eyebrow && <p className="text-xs font-semibold uppercase tracking-[0.08em] text-bark-500">{eyebrow}</p>}
              <h2 id="dialog-title" className="mt-1 text-xl font-medium leading-tight">{title}</h2>
              {meta && <div className="mt-2 text-sm text-ink-400">{meta}</div>}
            </div>
            {closeButton && onClose && (
              <button type="button" onClick={onClose} aria-label="Close" className="btn-ghost btn-icon -mr-2 -mt-1 h-10 w-10 text-ink-400">
                <Icon name="close" size={18} />
              </button>
            )}
          </div>
        ) : <h2 id="dialog-title" className="border-b border-cream-300 p-4 text-xl font-medium">{title}</h2>}
        <div className={`min-h-0 flex-1 overflow-y-auto ${icon ? 'p-3 sm:p-4' : eyebrow || meta ? 'p-4 sm:px-6' : 'p-4'}`}>{children}</div>
        {footer && <div className={`btn-row border-t border-cream-300 p-3 sm:gap-2 ${eyebrow || meta ? 'bg-cream-100/60 sm:rounded-b-3xl sm:px-6' : ''}`}>{footer}</div>}
      </div>
    </div>
  )
}

/** Yes/no confirmation built on Dialog. */
export function ConfirmDialog({ open, title, children, confirmLabel = 'Confirm', cancelLabel = 'Cancel', onConfirm, onCancel, busy = false, danger = false }) {
  return (
    <Dialog open={open} title={title} onClose={busy ? undefined : onCancel}
      footer={<>
        <button type="button" className="btn-secondary" onClick={onCancel} disabled={busy}>{cancelLabel}</button>
        <button type="button" data-autofocus className={danger ? 'btn-danger' : 'btn-primary'} onClick={onConfirm} disabled={busy}>{busy ? 'Please wait…' : confirmLabel}</button>
      </>}>
      <div className="text-sm text-ink-600">{children}</div>
    </Dialog>
  )
}
