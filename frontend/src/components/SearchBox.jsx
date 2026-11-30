import { useEffect, useRef } from 'react'
import { Icon } from './NavIcon'

// The app's one search box: search icon, one clear button (×), Esc clears, "/" anywhere on the page focuses it.
export default function SearchBox({ value, onChange, onClear, onSubmit, placeholder = 'Search', label, className = '' }) {
  const ref = useRef(null)
  const clear = () => { (onClear || (() => onChange('')))(); ref.current?.focus() }
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.target.closest?.('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return
      e.preventDefault(); ref.current?.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])
  return (
    <form role="search" className={`relative ${className}`} onSubmit={(e) => { e.preventDefault(); onSubmit?.(value.trim()) }}>
      <Icon name="search" size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400" />
      <input ref={ref} aria-keyshortcuts="/" className="input pl-10 pr-10" type="search" placeholder={placeholder} value={value}
        onChange={(e) => onChange(e.target.value)} aria-label={label || placeholder}
        onKeyDown={(e) => { if (e.key === 'Escape' && value) { e.preventDefault(); clear() } }} />
      {!value && <kbd aria-hidden className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-md border border-cream-300 bg-cream-100 px-1.5 font-sans text-xs text-ink-400 sm:block">/</kbd>}
      {value && (
        <button type="button" onClick={clear} aria-label="Clear search" title="Clear search"
          className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-ink-400 hover:bg-cream-200 hover:text-ink-600">
          <Icon name="close" size={14} />
        </button>
      )}
    </form>
  )
}
