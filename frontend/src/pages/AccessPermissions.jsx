import { Fragment, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, fmtDate, today } from '../api'
import { Alert, Dialog, Empty, LetterBadge, LevelBadge, PageHeader, Spinner, useAsync } from '../components/ui'
import { EntryModal, LetterModal } from '../components/EntryModal'
import { Icon } from '../components/NavIcon'
import { reasonText } from '../components/access'

const SHOWN = ['verbatim', 'summary', 'existence']  // levels drawn as badges; "none" is a quiet dash
const TABS = [['all', 'All'], ['text', 'Diary'], ['letter', 'Letters']]

// How much one beneficiary may see on the chosen date: "6 full text · 1 summary · 1 letter".
function totals(entries, decisions) {
  const n = { verbatim: 0, summary: 0, existence: 0, letter: 0 }
  for (const e of entries) {
    const level = decisions?.[String(e.id)]?.level || 'none'
    if (level === 'none') continue
    if (e.kind === 'letter') n.letter += 1
    else n[level] += 1
  }
  const parts = [[n.verbatim, 'full text'], [n.summary, 'summary'], [n.existence, 'date only'], [n.letter, n.letter === 1 ? 'letter' : 'letters']]
    .filter(([c]) => c > 0).map(([c, w]) => `${c} ${w}`)
  return parts.length ? parts.join(' · ') : 'Nothing'
}

export default function AccessPermissions() {
  const [date, setDate] = useState(today())
  const [q, setQ] = useState('')
  const [tab, setTab] = useState('all')
  const m = useAsync(() => api(`/api/access/matrix?on=${date}`), [date])
  const [focus, setFocus] = useState(null)
  const [openEntry, setOpenEntry] = useState(null)
  const [openLetter, setOpenLetter] = useState(null)
  const open = (e) => { const x = { ...e, entry_date: e.date }; if (e.kind === 'letter') setOpenLetter(x); else setOpenEntry(x) }

  const data = m.data
  const bens = data?.beneficiaries || []
  const nameOf = Object.fromEntries(bens.map((b) => [b.handle, b.display_name]))
  const ql = q.trim().toLowerCase()
  const match = (e) => !ql || [e.title, ...(e.topics || []), e.recipient && nameOf[e.recipient]].some((s) => (s || '').toLowerCase().includes(ql))
  const letters = (data?.entries || []).filter((e) => e.kind === 'letter' && match(e))
  const diary = (data?.entries || []).filter((e) => e.kind !== 'letter' && match(e))
  const byYear = diary.reduce((acc, e) => { (acc[e.date.slice(0, 4)] ||= []).push(e); return acc }, {})
  const years = Object.keys(byYear).sort().reverse()
  const cols = bens.length + 1

  const section = (title) => (
    <tr>
      <td colSpan={cols} className="border-b border-cream-300 bg-cream-100 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-bark-500">
        {title}
      </td>
    </tr>
  )
  const row = (e) => (
    <tr key={e.id} className="group">
      <td className="sticky left-0 z-[5] border-b border-cream-200 bg-cream-50 px-4 py-3 group-hover:bg-cream-100">
        <button type="button" onClick={() => open(e)} className="text-left text-base font-semibold hover:text-bark-500">{e.title || 'Untitled'}</button>
        {e.kind === 'letter' && <LetterBadge className="ml-2 align-middle" />}
        <span className="block text-xs text-ink-400">
          {fmtDate(e.date)}
          {e.kind === 'letter' && e.recipient ? ` · To ${nameOf[e.recipient] || e.recipient}` : e.topics.length ? ` · ${e.topics.join(', ')}` : ''}
        </span>
      </td>
      {bens.map((b) => {
        const d = data.decisions[b.handle]?.[String(e.id)]
        const level = d?.level || 'none'
        return (
          <td key={b.handle} className="border-b border-cream-200 px-4 py-3 group-hover:bg-cream-100/60">
            <button type="button" onClick={() => setFocus({ entry: e, b, d })} title={reasonText(d)}
              aria-label={`${b.display_name}, ${e.title || 'Untitled'}: ${level === 'none' ? 'Hidden' : level}`}
              className="rounded-full focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-gold-400/30">
              {SHOWN.includes(level) ? <LevelBadge level={level} /> : <span className="inline-block px-2.5 text-ink-300 hover:text-ink-500">—</span>}
            </button>
          </td>
        )
      })}
    </tr>
  )
  const nothing = (tab === 'letter' && !letters.length) || (tab === 'text' && !diary.length) || (tab === 'all' && !letters.length && !diary.length)

  return (
    <>
      <PageHeader title="Access permissions" actions={<Link to="/policy" className="btn-secondary">Edit policy</Link>} />

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Icon name="search" size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-400" />
          <input type="search" className="input pl-10" placeholder="Search entries and letters" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search entries and letters" />
        </div>
        <div role="tablist" aria-label="Show" className="inline-flex h-[38px] rounded-lg border border-cream-300 bg-cream-50 p-1">
          {TABS.map(([v, label]) => (
            <button key={v} type="button" role="tab" aria-selected={tab === v} onClick={() => setTab(v)}
              className={`rounded-md px-3 text-sm font-medium transition-colors ${tab === v ? 'bg-ink-700 text-cream-50' : 'text-ink-500 hover:bg-cream-200 hover:text-ink-700'}`}>{label}</button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="on" className="whitespace-nowrap text-sm text-ink-500">Evaluate on</label>
          <input id="on" type="date" className="input w-40 sm:w-44" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          <button type="button" className="btn-secondary btn-sm" disabled={date === today()} onClick={() => setDate(today())}>Today</button>
        </div>
      </div>

      {m.loading ? <Spinner label="Loading" /> : m.error ? <Alert>{m.error}</Alert> : !bens.length ? (
        <Empty title="No beneficiaries" action={<Link className="btn-primary" to="/beneficiaries">Add one</Link>} />
      ) : !data.entries.length ? (
        <Empty title="No entries yet" />
      ) : (
        <>
          {data.death_triggered && <div className="mb-3"><Alert kind="info">Vault sealed · this is live access</Alert></div>}
          <div className="card flex max-h-[calc(100dvh-215px)] flex-col overflow-hidden p-0 lg:max-h-[calc(100dvh-160px)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-cream-300 px-4 py-2 text-xs text-ink-400">
              <span>Access on {fmtDate(data.date)}</span>
              <span className="flex flex-wrap items-center gap-1.5">
                {SHOWN.map((l) => <LevelBadge key={l} level={l} />)}
                <span className="pl-1.5 text-ink-300">—</span><span>Hidden</span>
              </span>
            </div>
            {/* The table scrolls inside the card, so the names stay on top and the titles on the left. */}
            <div className="min-h-0 overflow-auto" data-testid="access-scroll">
              <table className="w-full min-w-[640px] border-separate border-spacing-0 text-sm">
                <thead>
                  <tr className="text-left">
                    <th className="sticky left-0 top-0 z-30 min-w-[180px] border-b border-cream-300 bg-cream-100 px-4 py-3 align-bottom font-medium">Entry</th>
                    {bens.map((b) => (
                      <th key={b.handle} className="sticky top-0 z-20 min-w-[170px] border-b border-cream-300 bg-cream-100 px-4 py-3 align-bottom font-normal">
                        <span className="flex items-center gap-2.5">
                          <span aria-hidden className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[23%] bg-cream-200 text-sm font-semibold text-ink-600">
                            {(b.first_name || b.display_name || '?').slice(0, 1).toUpperCase()}
                          </span>
                          <span className="min-w-0">
                            <span className="block whitespace-nowrap font-medium text-ink-700">{b.display_name}</span>
                            <span className="flex flex-wrap items-center gap-1 text-xs text-ink-400">
                              {b.relationship && <span>{b.relationship}</span>}
                              {b.executor && <span className="rounded-full bg-ink-700 px-1.5 text-[10px] font-medium uppercase tracking-wide text-cream-50">Executor</span>}
                            </span>
                          </span>
                        </span>
                        <span className="mt-1.5 block text-xs text-ink-400">{totals(data.entries, data.decisions[b.handle])}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {tab !== 'text' && letters.length > 0 && <>{section('Letters')}{letters.map(row)}</>}
                  {tab !== 'letter' && years.map((y) => (
                    <Fragment key={y}>{section(tab === 'all' ? `Diary · ${y}` : y)}{byYear[y].map(row)}</Fragment>
                  ))}
                  {nothing && (
                    <tr><td colSpan={cols} className="px-4 py-10 text-center text-ink-400">{ql ? 'No matches' : tab === 'letter' ? 'No letters' : 'No diary entries'}</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Why a person gets this level: the rule that decided it. */}
      <Dialog open={!!focus} onClose={() => setFocus(null)} title={focus ? `${focus.b.display_name} · ${focus.entry.title || 'Untitled'}` : ''}
        footer={<>
          <Link to="/policy" className="btn-secondary mr-auto">Edit policy</Link>
          <button type="button" data-autofocus className="btn-primary" onClick={() => setFocus(null)}>Close</button>
        </>}>
        {focus && (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <LevelBadge level={focus.d?.level || 'none'} />
              <span className="text-sm text-ink-400">on {fmtDate(data.date)}</span>
            </div>
            <p className="text-ink-600">{reasonText(focus.d)}</p>
            <p className="rounded-lg bg-cream-200 px-3 py-2 font-mono text-xs text-ink-500">
              decision({focus.b.handle}, {focus.entry.id}, {focus.d?.level || 'none'}, {focus.d?.reason || 'default_deny'})
            </p>
          </div>
        )}
      </Dialog>
      <EntryModal entry={openEntry} onClose={() => setOpenEntry(null)} onDeleted={() => { setOpenEntry(null); m.reload() }} />
      <LetterModal letter={openLetter} onClose={() => setOpenLetter(null)} />
    </>
  )
}
