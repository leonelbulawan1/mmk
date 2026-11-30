import { useEffect, useRef, useState } from 'react'
import { api, fmtDate } from '../api'
import { useAuth } from '../auth'
import { Link, useSearchParams } from 'react-router-dom'
import { Alert, Card, LevelBadge, PageHeader, useAsync } from '../components/ui'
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
    <div className="space-y-2 text-lg leading-relaxed">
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

export default function Assistant() {
  const { user } = useAuth()
  const isOwner = user.role === 'owner'
  const [params, setParams] = useSearchParams()
  const info = useAsync(() => api('/api/assistant/info'))
  const bens = useAsync(() => (isOwner ? api('/api/beneficiaries') : Promise.resolve([])))
  const asHandle = isOwner ? params.get('as') || '' : user.handle
  const [messages, setMessages] = useState([])
  const [question, setQuestion] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const endRef = useRef(null)
  const [openEntry, setOpenEntry] = useState(null)
  const [openLetter, setOpenLetter] = useState(null)
  // What the chosen beneficiary's assistant can draw on (owner preview).
  const scope = useAsync(() => (isOwner && asHandle ? api(`/api/assistant/scope?as_handle=${asHandle}`) : Promise.resolve(null)), [asHandle])
  // "New chat": messages up to this id are hidden and not sent as context (remembered in this browser).
  const startKey = `mmk.chat.${user.id}.${asHandle || 'me'}`
  const readStart = () => { try { return Number(localStorage.getItem(startKey)) || 0 } catch { return 0 } }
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
    try { localStorage.setItem(startKey, String(lastId)) } catch { /* private mode: this chat only */ }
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
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }) }, [messages, busy])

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
  if (!isOwner && user.owner?.allow_ai_answers === false) {
    return (
      <>
        <PageHeader title="Ask MMK" />
        <Card className="text-center text-ink-500">{ownerName} chose not to let the AI assistant answer questions about their diary. You can still read the letters and entries they shared with you.</Card>
      </>
    )
  }
  if (!isOwner && !user.owner?.death_triggered) {
    return (
      <>
        <PageHeader title="Ask MMK" />
        <Card className="text-center text-ink-500">Not available yet.</Card>
      </>
    )
  }
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`
  return (
    <div className="flex h-[calc(100dvh-103px)] flex-col lg:h-[calc(100dvh-36px)]">
      <PageHeader title={isOwner ? 'AI assistant preview' : 'MMK AI Legacy Assistant'} />
      <Card className="flex min-h-0 flex-1 flex-col p-0">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-cream-300 px-4 py-3">
          {isOwner && (
            <>
              <label htmlFor="as" className="text-sm font-medium text-ink-600">Preview as</label>
              <select id="as" className="input w-60" value={asHandle} onChange={(e) => setParams(e.target.value ? { as: e.target.value } : {})}>
                <option value="">Choose a beneficiary…</option>
                {(bens.data || []).filter((b) => b.active).map((b) => <option key={b.handle} value={b.handle}>{b.display_name}</option>)}
              </select>
              {asHandle && scope.data && (
                <Link to="/policy?view=access" className="inline-flex items-center gap-1.5 text-sm text-ink-500 hover:text-ink-700 hover:underline" title="Access permissions">
                  <NavIcon name="access" size={14} />
                  {count(scope.data.readable_entries, 'entry', 'entries')} · {count(scope.data.letters, 'letter', 'letters')}
                  {scope.data.entries > scope.data.readable_entries && <span className="text-ink-400">· {scope.data.entries - scope.data.readable_entries} date only</span>}
                </Link>
              )}
            </>
          )}
          <div className="ml-auto flex items-center gap-3">
            {info.data && (
              <span className={`text-xs ${info.data.configured ? 'text-ink-400' : 'text-rose-600'}`} title={info.data.configured ? 'AI model' : 'AI model not connected'}>
                {modelName(info.data)}
              </span>
            )}
            <button type="button" className="btn-secondary btn-sm" onClick={newChat} disabled={busy || messages.length === 0}>
              <NavIcon name="plus" size={14} />New chat
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-6" aria-live="polite">
          {messages.length === 0 && !busy && (
            <div className="py-10 text-center">
              <p className="text-xl font-medium text-bark-500">What would you like to remember?</p>
              {(!isOwner || asHandle) && (
                <div className="mt-6 flex flex-wrap justify-center gap-2">
                  {suggestionsFor((isOwner ? user.first_name : user.owner?.first_name) || ownerName || 'they', isOwner).map((s) => <button key={s} className="btn-secondary btn-sm" onClick={() => ask(s)}>{s}</button>)}
                </div>
              )}
            </div>
          )}
          {messages.map((m, i) => m.role === 'user' ? (
            <div key={i} className="flex justify-end"><p className="max-w-[80%] rounded-2xl rounded-br-md bg-ink-700 px-4 py-2.5 text-cream-50">{m.text}</p></div>
          ) : (
            <div key={i} className="max-w-[92%] rounded-2xl rounded-bl-md border border-cream-300 bg-cream-100 px-5 py-4 fade-in">
              <Answer text={m.text} />
              {m.fallback && <p className="mt-2 text-xs text-ink-400">Basic answer · AI model unavailable</p>}
              {m.citations?.length > 0 && (
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-cream-300 pt-3 text-xs text-ink-400">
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
            <div className="inline-flex items-center gap-1.5 rounded-2xl rounded-bl-md border border-cream-300 bg-cream-100 px-5 py-4" role="status" aria-label="Answering">
              {[0, 1, 2].map((d) => <span key={d} className="h-2 w-2 animate-bounce rounded-full bg-bark-400" style={{ animationDelay: `${d * 150}ms` }} />)}
            </div>
          )}
          <div ref={endRef} />
        </div>

        {error && <div className="px-4 pb-2"><Alert onClose={() => setError('')}>{error}</Alert></div>}
        <form className="flex gap-2 border-t border-cream-300 p-4" onSubmit={(e) => { e.preventDefault(); ask() }}>
          <input className="input flex-1" placeholder={isOwner && !asHandle ? 'Choose a beneficiary first' : 'Ask a question…'} value={question}
            disabled={isOwner && !asHandle} onChange={(e) => setQuestion(e.target.value)} maxLength={2000} aria-label="Question" />
          <button className="btn-primary" disabled={busy || !question.trim() || (isOwner && !asHandle)}><NavIcon name="send" size={16} />Ask</button>
        </form>
      </Card>
      <EntryModal entry={openEntry} onClose={() => setOpenEntry(null)} onDeleted={() => setOpenEntry(null)} />
      <LetterModal letter={openLetter} onClose={() => setOpenLetter(null)} />
    </div>
  )
}
