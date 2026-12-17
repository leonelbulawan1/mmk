import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { api, fmtDate } from '../api'
import { useAuth } from '../auth'
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom'
import { Alert, LevelBadge, useAsync } from '../components/ui'
import { EntryModal, LetterModal } from '../components/EntryModal'
import NavIcon from '../components/NavIcon'

const suggestionsFor = (first, isOwner) => [`What did ${first} love?`, 'Tell me about family trips.',
  isOwner ? 'What did I write about this person?' : 'What did the letters to me say?', `What was ${first} proud of?`]

// One line of an answer: [YYYY-MM-DD] citations become date chips, bare dates are written out, **bold** is kept.
function Inline({ text }) {
  const parts = text.split(/(\[\d{4}-\d{2}-\d{2}\]|\*\*[^*]+\*\*|\b\d{4}-\d{2}-\d{2}\b)/g)
  return parts.map((p, i) => {
    if (/^\[\d{4}-\d{2}-\d{2}\]$/.test(p)) {
      return <span key={i} className="mx-0.5 rounded-md bg-gold-400/20 px-1.5 py-0.5 font-sans text-xs text-bark-600">{fmtDate(p.slice(1, -1))}</span>
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(p)) return <span key={i}>{fmtDate(p)}</span>
    if (/^\*\*[^*]+\*\*$/.test(p)) return <strong key={i} className="font-semibold">{p.slice(2, -2)}</strong>
    return <span key={i}>{p}</span>
  })
}

// An answer: paragraphs, and lines starting with "-", "*" or "1." shown as a list.
export function Answer({ text }) {
  const blocks = []
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    const item = line.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/)
    if (item) {
      const last = blocks[blocks.length - 1]
      if (last?.list) last.items.push(item[1]); else blocks.push({ list: true, items: [item[1]] })
    } else if (line) blocks.push({ list: false, text: line.replace(/^#+\s*/, '') })
  }
  return (
    <div className="space-y-2 text-[15px] leading-relaxed">
      {blocks.map((b, i) => b.list ? (
        <ul key={i} className="list-disc space-y-1 pl-6 marker:text-bark-400">
          {b.items.map((it, j) => <li key={j}><Inline text={it} /></li>)}
        </ul>
      ) : <p key={i}><Inline text={b.text} /></p>)}
    </div>
  )
}

const PROVIDERS = { gemini: 'Google Gemini', anthropic: 'Anthropic Claude', openai: 'OpenAI' }
const modelName = (d) => (d.provider === 'offline' || !d.configured ? 'Built-in model' : `${PROVIDERS[d.provider] || d.provider} · ${d.model}`)
const lsGet = (k) => { try { return localStorage.getItem(k) } catch { return null } }
const lsSet = (k, v) => { try { localStorage.setItem(k, v) } catch { /* private mode: this visit only */ } }

// The AI assistant lives in a round button at the bottom right of every page. Anything can open it
// (useChat().open(handle)); the conversation stays while the person moves between pages.
const ChatCtx = createContext({ open: () => {}, available: false })
export const useChat = () => useContext(ChatCtx)

export function ChatProvider({ children }) {
  const { user } = useAuth()
  const location = useLocation()
  const isOwner = user.role === 'owner'
  const available = isOwner || (!!user.owner?.death_triggered && user.owner?.allow_ai_answers !== false)
  const [isOpen, setOpen] = useState(false)
  const [started, setStarted] = useState(false)  // keep the chat mounted after the first open
  const asKey = `mmk.chat.as.${user.id}`
  const [asHandle, setAs] = useState(() => (isOwner ? lsGet(asKey) || '' : user.handle))
  const setAsHandle = (h) => { setAs(h); lsSet(asKey, h) }
  const open = (handle) => {
    if (!available) return
    if (handle && isOwner) setAsHandle(handle)
    setStarted(true); setOpen(true)
  }
  const writing = location.pathname.startsWith('/entries/new')
  return (
    <ChatCtx.Provider value={{ open, available }}>
      {children}
      {available && !writing && (
        <>
          {started && (
            <section aria-label="MMK AI" aria-hidden={!isOpen}
              onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false) }}
              className={`fixed inset-0 z-40 ${isOpen ? 'flex' : 'hidden'} flex-col overflow-hidden border-cream-300 bg-cream-50 shadow-pop sm:inset-auto sm:bottom-20 sm:right-4 sm:h-[min(640px,calc(100dvh-8rem))] sm:w-[400px] sm:rounded-2xl sm:border fade-in`}>
              <Chat asHandle={asHandle} setAsHandle={setAsHandle} onClose={() => setOpen(false)} visible={isOpen} />
            </section>
          )}
          <button type="button" onClick={() => (isOpen ? setOpen(false) : open())} aria-expanded={isOpen}
            aria-label={isOpen ? 'Close chat' : 'Chat with MMK AI'} title={isOpen ? 'Close chat' : 'Chat with MMK AI'}
            className={`fixed bottom-4 right-4 z-40 h-12 w-12 items-center justify-center rounded-full bg-moss-200 text-moss-900 shadow-pop transition hover:bg-moss-300 focus:outline-none focus-visible:ring-4 focus-visible:ring-gold-400/50 ${isOpen ? 'hidden sm:flex' : 'flex'}`}>
            <NavIcon name={isOpen ? 'chevron-down' : 'assistant'} size={22} />
          </button>
        </>
      )}
    </ChatCtx.Provider>
  )
}

// Old address: opens the chat over the home page.
export default function AssistantRedirect() {
  const { user } = useAuth()
  const { open } = useChat()
  const [params] = useSearchParams()
  useEffect(() => { open(params.get('as') || undefined) }, [])  // eslint-disable-line react-hooks/exhaustive-deps
  return <Navigate to={user.role === 'owner' ? '/dashboard' : '/home'} replace />
}

function Chat({ asHandle, setAsHandle, onClose, visible }) {
  const { user } = useAuth()
  const isOwner = user.role === 'owner'
  const info = useAsync(() => api('/api/assistant/info'))
  const bens = useAsync(() => (isOwner ? api('/api/beneficiaries') : Promise.resolve([])))
  const [messages, setMessages] = useState([])
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const endRef = useRef(null)
  const inputRef = useRef(null)
  const [openEntry, setOpenEntry] = useState(null)
  const [openLetter, setOpenLetter] = useState(null)
  // What the chosen beneficiary's assistant can draw on (owner preview).
  const scope = useAsync(() => (isOwner && asHandle ? api(`/api/assistant/scope?as_handle=${asHandle}`) : Promise.resolve(null)), [asHandle])
  // "New chat": messages up to this id are hidden and not sent as context (remembered in this browser).
  const startKey = `mmk.chat.${user.id}.${asHandle || 'me'}`
  const readStart = () => Number(lsGet(startKey)) || 0
  const [chatStart, setChatStart] = useState(readStart)
  useEffect(() => { setChatStart(readStart()) }, [startKey])  // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (isOwner && !asHandle) { setMessages([]); return }
    const qs = isOwner ? `?as_handle=${asHandle}` : ''
    const start = readStart()
    api(`/api/assistant/history${qs}`).then((h) => setMessages(h.filter((m) => m.id > start).flatMap((m) => [
      { role: 'user', text: m.question }, { role: 'assistant', id: m.id, text: m.answer, citations: m.citations }])))
      .catch((e) => setError(e.message))
  }, [asHandle, isOwner])  // eslint-disable-line react-hooks/exhaustive-deps

  const lastId = [...messages].reverse().find((m) => m.id)?.id || chatStart
  const newChat = () => {
    lsSet(startKey, String(lastId))
    setChatStart(lastId); setMessages([]); setError('')
  }
  // Sources open the entry or letter itself (owner preview; beneficiaries read them on their own pages).
  const openSource = async (c) => {
    if (!isOwner) return
    try {
      const e = await api(`/api/entries/${c.entry_id}`)
      if (e.kind === 'letter') setOpenLetter(e); else setOpenEntry(e)
    } catch (err) { setError(err.message) }
  }
  useEffect(() => { if (visible) endRef.current?.scrollIntoView({ block: 'end' }) }, [messages, busy, visible])
  useEffect(() => { if (visible) inputRef.current?.focus() }, [visible, asHandle])

  const ask = async (q) => {
    const text = (q ?? question).trim()
    if (!text || busy) return
    setQuestion(''); setError(''); setBusy(true)
    setMessages((m) => [...m, { role: 'user', text }])
    try {
      const body = { question: text, history_after: chatStart || null, ...(isOwner ? { as_handle: asHandle } : {}) }
      const res = await api('/api/assistant/ask', { method: 'POST', body })
      setMessages((m) => [...m, { role: 'assistant', id: res.message_id, text: res.answer, citations: res.citations, fallback: res.model?.fallback }])
    } catch (e) { setError(e.message); setMessages((m) => m.slice(0, -1)); setQuestion(text) } finally { setBusy(false) }
  }

  const ownerName = isOwner ? user.display_name : user.owner?.display_name
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`
  return (
    <>
      <header className="flex items-center gap-3 border-b border-cream-300 bg-cream-100 px-4 py-3">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-moss-200 text-moss-900"><NavIcon name="assistant" size={18} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold leading-tight text-ink-700">{isOwner ? 'MMK AI · preview' : 'MMK AI'}</h2>
          {info.data && (
            <p className={`truncate text-xs ${info.data.configured ? 'text-ink-400' : 'text-rose-600'}`} title={info.data.configured ? 'AI model' : 'AI model not connected'}>
              {modelName(info.data)}
            </p>
          )}
        </div>
        <button type="button" className="btn-ghost btn-icon btn-sm" onClick={newChat} disabled={busy || messages.length === 0} title="New chat" aria-label="New chat">
          <NavIcon name="plus" size={18} />
        </button>
      </header>

      {isOwner && (
        <div className="flex items-center gap-2 border-b border-cream-300 px-4 py-2">
          <label htmlFor="as" className="shrink-0 text-xs font-medium text-ink-500">Preview as</label>
          <select id="as" className="input h-8 min-w-0 flex-1 py-0 text-sm" value={asHandle} onChange={(e) => setAsHandle(e.target.value)}>
            <option value="">Choose a beneficiary…</option>
            {(bens.data || []).filter((b) => b.active).map((b) => <option key={b.handle} value={b.handle}>{b.display_name}</option>)}
          </select>
          {asHandle && scope.data && (
            <Link to="/policy?view=access" onClick={onClose} className="inline-flex shrink-0 items-center gap-1 text-xs text-ink-500 hover:text-ink-700 hover:underline" title="Access permissions">
              <NavIcon name="access" size={12} />
              {count(scope.data.readable_entries, 'entry', 'entries')} · {count(scope.data.letters, 'letter', 'letters')}
            </Link>
          )}
        </div>
      )}

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-3" aria-live="polite">
        {messages.length === 0 && !busy && (
          <div className="py-6 text-center">
            <p className="text-lg font-medium text-bark-500">What would you like to remember?</p>
            {(!isOwner || asHandle) && (
              <div className="mt-5 flex flex-col items-center gap-2">
                {suggestionsFor((isOwner ? user.first_name : user.owner?.first_name) || ownerName || 'they', isOwner).map((s) => <button key={s} className="btn-secondary btn-sm" onClick={() => ask(s)}>{s}</button>)}
              </div>
            )}
          </div>
        )}
        {messages.map((m, i) => m.role === 'user' ? (
          <div key={i} className="flex justify-end"><p className="max-w-[85%] rounded-2xl rounded-br-md bg-moss-200 px-3.5 py-2 text-[15px] text-moss-900">{m.text}</p></div>
        ) : (
          <div key={i} className="max-w-[95%] rounded-2xl rounded-bl-md border border-cream-300 bg-cream-100 px-4 py-3 fade-in">
            <Answer text={m.text} />
            {m.fallback && <p className="mt-2 text-xs text-ink-400">Basic answer · AI model unavailable</p>}
            {m.citations?.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-cream-300 pt-2.5 text-xs text-ink-400">
                Sources:
                {m.citations.map((c) => {
                  const label = <>{c.kind === 'letter' ? 'Letter' : 'Entry'} of {fmtDate(c.date)} <LevelBadge level={c.access} /></>
                  return isOwner
                    ? <button key={c.entry_id} type="button" onClick={() => openSource(c)} className="inline-flex items-center gap-1 rounded-md px-1 hover:bg-cream-200 hover:text-ink-700">{label}</button>
                    : <span key={c.entry_id} className="inline-flex items-center gap-1">{label}</span>
                })}
              </div>
            )}
          </div>
        ))}
        {busy && (
          <div className="inline-flex items-center gap-1.5 rounded-2xl rounded-bl-md border border-cream-300 bg-cream-100 px-4 py-3" role="status" aria-label="Answering">
            {[0, 1, 2].map((d) => <span key={d} className="h-2 w-2 animate-bounce rounded-full bg-bark-400" style={{ animationDelay: `${d * 150}ms` }} />)}
          </div>
        )}
        <div ref={endRef} className="!mt-0 h-0" aria-hidden />
      </div>

      {error && <div className="px-4 pb-2"><Alert onClose={() => setError('')}>{error}</Alert></div>}
      <form className="flex gap-2 border-t border-cream-300 p-3" onSubmit={(e) => { e.preventDefault(); ask() }}>
        <input ref={inputRef} className="input flex-1" placeholder={isOwner && !asHandle ? 'Choose a beneficiary first' : 'Ask a question…'} value={question}
          disabled={isOwner && !asHandle} onChange={(e) => setQuestion(e.target.value)} maxLength={2000} aria-label="Question" />
        <button className="btn-primary btn-icon" disabled={busy || !question.trim() || (isOwner && !asHandle)} aria-label="Ask" title="Ask"><NavIcon name="send" size={16} /></button>
        {/* Phones: the round button sits in this row while the chat fills the screen, so no strip is left under it. */}
        <button type="button" onClick={onClose} aria-label="Close chat" title="Close chat"
          className="flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full bg-moss-200 text-moss-900 hover:bg-moss-300 sm:hidden">
          <NavIcon name="chevron-down" size={20} />
        </button>
      </form>
      <EntryModal entry={openEntry} onClose={() => setOpenEntry(null)} onDeleted={() => setOpenEntry(null)} />
      <LetterModal letter={openLetter} onClose={() => setOpenLetter(null)} />
    </>
  )
}
