import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api, fmtDate, today } from '../api'
import { Alert, Dialog, Empty, LetterBadge, LevelBadge, PageHeader, Spinner, useAsync } from '../components/ui'
import { EntryModal, LetterModal } from '../components/EntryModal'
import { reasonText } from '../components/access'

const LEVELS = ['none', 'existence', 'summary', 'verbatim']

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
  const m = useAsync(() => api(`/api/access/matrix?on=${date}`), [date])
  const [focus, setFocus] = useState(null)
  const [openEntry, setOpenEntry] = useState(null)
  const [openLetter, setOpenLetter] = useState(null)
  const open = (e) => { const x = { ...e, entry_date: e.date }; if (e.kind === 'letter') setOpenLetter(x); else setOpenEntry(x) }

  return (
    <>
      <PageHeader title="Access permissions" actions={<Link to="/policy" className="btn-secondary">Edit policy</Link>} />

      <div className="card mb-4 flex flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3">
        <div className="flex items-center gap-2">
          <label htmlFor="on" className="whitespace-nowrap text-sm font-medium text-ink-600">Evaluate on</label>
          <input id="on" type="date" className="input w-40 sm:w-44" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          <button type="button" className="btn-secondary btn-sm" disabled={date === today()} onClick={() => setDate(today())}>Today</button>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-xs sm:ml-auto">
          <span className="mr-1 text-ink-400">Levels</span>
          {LEVELS.map((l) => <LevelBadge key={l} level={l} />)}
        </div>
      </div>

      {m.loading ? <Spinner label="Loading" /> : m.error ? <Alert>{m.error}</Alert> : !m.data.beneficiaries.length ? (
        <Empty title="No beneficiaries" action={<Link className="btn-primary" to="/beneficiaries">Add one</Link>} />
      ) : !m.data.entries.length ? (
        <Empty title="No entries yet" />
      ) : (
        <>
          {m.data.death_triggered && <div className="mb-4"><Alert kind="info">Vault sealed · this is live access</Alert></div>}
          {/* The table scrolls inside the card, so the names stay at the top and the titles on the left. */}
          <div className="card max-h-[calc(100dvh-230px)] overflow-auto p-0 lg:max-h-[calc(100dvh-190px)]">
            <table className="w-full min-w-[640px] border-separate border-spacing-0 text-sm">
              <thead>
                <tr className="text-left">
                  <th className="sticky left-0 top-0 z-30 border-b border-cream-300 bg-cream-100 px-4 py-3 align-bottom font-medium">Entry</th>
                  {m.data.beneficiaries.map((b) => (
                    <th key={b.handle} className="sticky top-0 z-20 border-b border-cream-300 bg-cream-100 px-4 py-3 align-bottom font-medium">
                      {b.display_name}
                      <span className="block text-xs font-normal text-ink-400">{totals(m.data.entries, m.data.decisions[b.handle])}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {m.data.entries.map((e) => (
                  <tr key={e.id} className="group">
                    <td className="sticky left-0 z-10 border-b border-cream-200 bg-cream-50 px-4 py-3 group-last:border-0 group-hover:bg-cream-100">
                      <button type="button" onClick={() => open(e)} className="text-left text-base font-semibold hover:text-bark-500">{e.title || 'Untitled'}</button>
                      {e.kind === 'letter' && <LetterBadge className="ml-2 align-middle" />}
                      <span className="block text-xs text-ink-400">{fmtDate(e.date)}{e.topics.length ? ` · ${e.topics.join(', ')}` : ''}</span>
                    </td>
                    {m.data.beneficiaries.map((b) => {
                      const d = m.data.decisions[b.handle]?.[String(e.id)]
                      return (
                        <td key={b.handle} className="border-b border-cream-200 px-4 py-3 group-last:border-0 group-hover:bg-cream-100/60">
                          <button type="button" className="rounded-full focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-gold-400/30"
                            onClick={() => setFocus({ entry: e, b, d })} title={reasonText(d)} aria-label={`${b.display_name}, ${e.title || 'Untitled'}: why`}>
                            <LevelBadge level={d?.level || 'none'} />
                          </button>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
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
              <span className="text-sm text-ink-400">on {fmtDate(m.data.date)}</span>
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
