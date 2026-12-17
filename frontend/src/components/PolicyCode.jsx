import { forwardRef, useEffect, useRef, useState } from 'react'

// Words of the policy language (backend/app/policy_lang/lexer.py).
const ACTION = new Set(['allow', 'deny', 'release', 'group'])
const LEVEL = new Set(['existence', 'summary', 'verbatim'])
const WORD = new Set(['letters', 'to', 'access', 'entries', 'everyone', 'about', 'mentioning', 'from', 'until', 'after', 'death'])
const TOKEN = /(#.*$)|("(?:[^"\\]|\\.)*"?)|(\b\d{4}-\d{2}-\d{2}\b)|([A-Za-z_][\w-]*)|([=,;])/g

// One line of policy source as coloured spans.
function highlight(line) {
  const out = []
  let last = 0
  for (const m of line.matchAll(TOKEN)) {
    if (m.index > last) out.push(line.slice(last, m.index))
    const [text, comment, string, date, word] = m
    const w = word?.toLowerCase()
    const cls = comment ? 'italic text-ink-400'
      : string ? 'text-sage-600'
      : date ? 'text-bark-500'
      : w && ACTION.has(w) ? 'font-semibold text-ink-700'
      : w && LEVEL.has(w) ? 'text-[#BDB3E3]'
      : w && WORD.has(w) ? 'text-bark-600'
      : word ? 'text-ink-600'
      : 'text-ink-400'
    out.push(<span key={m.index} className={cls}>{text}</span>)
    last = m.index + text.length
  }
  if (last < line.length) out.push(line.slice(last))
  return out
}

const LINE = 24  // px: the gutter, the colours and the text share one line height, so numbers never drift

/**
 * The policy editor: line numbers that match the real lines (no wrapping), colours under a transparent
 * textarea, and one scroll position for all three.
 */
const PolicyCode = forwardRef(function PolicyCode({ value, onChange, readOnly, errorLines = [] }, ref) {
  const [scroll, setScroll] = useState({ top: 0, left: 0 })
  const local = useRef(null)
  const lines = value.split('\n')
  const bad = new Set(errorLines)
  const setRefs = (el) => { local.current = el; if (typeof ref === 'function') ref(el); else if (ref) ref.current = el }
  // Below the large-screen layout the box is as tall as its lines (no scrolling inside it), because on a
  // phone a swipe that starts inside a scrolling box moves the box, not the page. Wide lines still scroll sideways.
  const [small, setSmall] = useState(() => typeof matchMedia === 'function' && matchMedia('(max-width: 1023px)').matches)
  useEffect(() => {
    if (typeof matchMedia !== 'function') return undefined
    const mq = matchMedia('(max-width: 1023px)')
    const on = () => setSmall(mq.matches)
    mq.addEventListener?.('change', on)
    return () => mq.removeEventListener?.('change', on)
  }, [])
  const grow = small ? { height: Math.max(480, lines.length * LINE + 32 + 16), overflowY: 'hidden', resize: 'none' } : {}
  return (
    <div className="relative font-mono text-sm">
      {/* The gutter is as tall as the text box, never taller: it only shows the lines in view. */}
      <div aria-hidden className="absolute inset-y-0 left-0 w-12 select-none overflow-hidden rounded-bl-lg border-r border-cream-300 bg-cream-100">
        <div data-testid="policy-gutter" style={{ transform: `translateY(${-scroll.top}px)` }} className="py-4">
          {lines.map((_, i) => (
            <div key={i} style={{ height: LINE, lineHeight: `${LINE}px` }}
              className={`pr-3 text-right text-xs ${bad.has(i + 1) ? 'font-semibold text-rose-600' : 'text-ink-400'}`}>{i + 1}</div>
          ))}
        </div>
      </div>
      <div className="relative ml-12 min-w-0 overflow-hidden">
        <pre aria-hidden className="pointer-events-none absolute inset-0 m-0 overflow-hidden whitespace-pre px-4 py-4"
          style={{ lineHeight: `${LINE}px`, tabSize: 2 }}>
          <code style={{ display: 'block', transform: `translate(${-scroll.left}px, ${-scroll.top}px)` }}>
            {lines.map((l, i) => <div key={i} style={{ height: LINE }} className={bad.has(i + 1) ? 'bg-rose-100/60' : ''}>{highlight(l)}{'​'}</div>)}
          </code>
        </pre>
        <textarea ref={setRefs} value={value} onChange={(e) => onChange(e.target.value)} readOnly={readOnly}
          spellCheck={false} wrap="off" aria-label="Policy source"
          onScroll={(e) => setScroll({ top: e.currentTarget.scrollTop, left: e.currentTarget.scrollLeft })}
          className="relative block min-h-[480px] w-full resize-y whitespace-pre bg-transparent px-4 py-4 text-transparent caret-ink-700 selection:bg-gold-400/30 focus:outline-none"
          style={{ lineHeight: `${LINE}px`, tabSize: 2, WebkitTextFillColor: 'transparent', ...grow }} />
      </div>
    </div>
  )
})

export default PolicyCode
