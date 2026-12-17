import { useState } from 'react'
import { api, fmtDate } from '../api'
import { Alert, Card, Hash, PageHeader, Section, Spinner, Tag, useAsync, useToast } from '../components/ui'
import NavIcon from '../components/NavIcon'
import { FOOT } from './Settings'

// Phones and tablets show the newest rows first in pages of PAGE, with "Show more"; desktops keep the whole list in a scroll box.
const PAGE = 10
const detailText = (detail, short = false) => Object.entries(detail || {}).map(([k, val]) => {
  const v = Array.isArray(val) ? val.join(', ') : typeof val === 'object' && val ? JSON.stringify(val) : String(val)
  return `${k}: ${short ? v.replace(/\b[0-9a-f]{32,}\b/g, (h) => `${h.slice(0, 12)}…`) : v}`  // phones: long hashes shortened
}).join(' · ')
function ShowMore({ shown, total, onMore }) {
  if (total <= shown) return null
  return (
    <button type="button" className="btn-secondary mt-3 w-full lg:hidden" onClick={onMore}>
      Show more <span className="text-ink-400">({total - shown} left)</span>
    </button>
  )
}

function Report({ title, r }) {
  return (
    <Card>
      <p className="text-xs uppercase tracking-wider text-ink-400">{title}</p>
      <p className={`mt-1 text-2xl font-semibold ${r.ok ? 'text-sage-600' : 'text-rose-600'}`}>{r.ok ? 'Verified' : 'Verification failed'}</p>
      <p className="text-sm text-ink-400">{r.length} records · head <Hash value={r.head} /></p>
      {r.problems.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm text-rose-600">{r.problems.map((p, i) => <li key={i}>#{p.seq} {p.ref}: {p.problem}</li>)}</ul>
      )}
    </Card>
  )
}

// Inside Settings it is one section with its buttons in the footer; on its own, a page.
function Wrap({ embedded, actions, children }) {
  if (embedded) return <Section id="vault" title="Vault integrity" bodyClassName="p-5 sm:p-6">{children}<div className={FOOT}>{actions}</div></Section>
  return <><PageHeader title="Vault integrity" actions={actions} />{children}</>
}

function Records({ embedded, title, children }) {
  if (embedded) return <div className="mt-6">{title}<div className="mt-4">{children}</div></div>
  return <Section className="mt-6" bodyClassName="p-5 sm:p-6" title={title}>{children}</Section>
}

// Shown inside Settings (embedded) as one section; the old /vault address leads there.
export default function VaultIntegrity({ embedded = false }) {
  const v = useAsync(() => api('/api/vault/verify'))
  const audit = useAsync(() => api('/api/vault/audit'))
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [view, setView] = useState('chain')
  const [chainShown, setChainShown] = useState(PAGE)
  const [auditShown, setAuditShown] = useState(PAGE)
  const [openRow, setOpenRow] = useState(null)
  const toast = useToast()

  const exportVault = async () => {
    setExporting(true)
    try {
      const data = await api('/api/vault/export')
      if (import.meta.env.VITE_WEB_RUNTIME === '1') {
        // Downloads are not available inside the hosted demo frame, so copy the export instead.
        await navigator.clipboard.writeText(JSON.stringify(data, null, 2))
        setError('')
        setCopied(true); toast('Vault export copied to the clipboard.')
        return
      }
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
      const a = Object.assign(document.createElement('a'), { href: url, download: `alaala-vault-${new Date().toISOString().slice(0, 10)}.json` })
      a.click(); URL.revokeObjectURL(url); toast('Vault export downloaded.')
    } catch (e) { setError(e.message) } finally { setExporting(false) }
  }

  const actions = <>
    <button className="btn-secondary" onClick={() => { v.reload(); audit.reload() }}>Verify again</button>
    <button className="btn-secondary" onClick={exportVault} disabled={exporting}>{exporting ? 'Exporting…' : copied ? 'Copied' : import.meta.env.VITE_WEB_RUNTIME === '1'
      ? <><span className="sm:hidden">Copy JSON</span><span className="hidden sm:inline">Copy vault export (JSON)</span></>
      : <><span className="sm:hidden">Export JSON</span><span className="hidden sm:inline">Export vault (JSON)</span></>}</button>
  </>
  return (
    <Wrap embedded={embedded} actions={actions}>
      <Alert onClose={() => setError('')}>{error}</Alert>
      {v.loading ? <Spinner label="Verifying your vault" /> : v.error ? (
        <div className="mb-6 rounded-2xl bg-cream-200 px-6 py-4 text-ink-600" role="status">
          <p className="text-xl font-semibold">We couldn't verify your vault</p>
          <p className="mt-1 text-sm">{v.error} This doesn't mean anything changed.</p>
          <button className="btn-secondary mt-3" onClick={() => { v.reload(); audit.reload() }}>Try again</button>
        </div>
      ) : (
        <>
          <div className={`mb-6 flex items-start gap-4 rounded-2xl border px-6 py-5 ${v.data.ok ? 'border-sage-600/20 bg-sage-100 text-sage-600' : 'border-rose-600/20 bg-rose-100 text-rose-600'}`}>
            <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-cream-200"><NavIcon name={v.data.ok ? 'access' : 'close'} size={20} /></span>
            <div>
            <p className="text-xl font-semibold">{v.data.ok ? 'Verified: every record matches its hash' : 'Verification failed'}</p>
            <p className="text-sm">{v.data.ok
              ? `Checked ${new Date().toLocaleString()}`
              : 'Some records don’t match their hashes. Sharing is paused.'}</p>
            {v.data.sealed && <p className="text-sm">The vault is sealed.</p>}
            </div>
          </div>
          <div className={`grid gap-4 ${embedded ? 'xl:grid-cols-3' : 'md:grid-cols-3'}`}>
            <Report title="Entries & revisions" r={v.data.entries} />
            <Report title="Policy versions" r={v.data.policy} />
            <Report title="Audit log" r={v.data.audit} />
          </div>

        </>
      )}

      <Records embedded={embedded}
        title={<div role="tablist" className="flex w-full rounded-xl border border-cream-300 bg-cream-100 p-1 text-sm font-medium sm:inline-flex sm:w-auto">
          {[['chain', 'Record chain', v.data?.records?.length], ['audit', 'Audit log', audit.data?.length]].map(([k, l, n]) => (
            <button key={k} role="tab" aria-selected={view === k} onClick={() => setView(k)}
              className={`flex-1 rounded-lg px-3 py-1.5 transition sm:flex-none ${view === k ? 'bg-moss-200 text-moss-900' : 'text-ink-500 hover:bg-cream-200'}`}>
              {l}{n != null && <span className={`ml-1.5 text-xs ${view === k ? 'text-moss-600' : 'text-ink-400'}`}>{n}</span>}
            </button>
          ))}
        </div>}>
        {view === 'chain' ? (v.data ? <div className="overflow-x-auto pl-2 lg:max-h-[32rem] lg:overflow-auto">
            <ol className="relative space-y-3 border-l-2 border-gold-400/60 pl-6">
            {v.data.records.map((r, i) => (
              <li key={r.seq} className={`relative ${i >= chainShown ? 'max-lg:hidden' : ''}`}>
                <span className="absolute -left-[31px] top-1.5 h-3 w-3 rounded-full border-2 border-gold-500 bg-cream-50" />
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
                  <span className="font-mono text-xs text-ink-400">#{r.seq}</span>
                  <Tag tone={r.kind === 'revision' ? 'bark' : 'cream'}>{r.kind}</Tag>
                  <span className="font-medium">{r.title || (r.kind === 'revision' ? r.ref : 'Untitled')}</span>
                  {r.date && <span className="text-xs text-ink-400">{fmtDate(r.date)}</span>}
                  <span className="text-xs text-ink-400">prev <Hash value={r.prev_hash} n={8} /> → <Hash value={r.hash} n={8} /></span>
                </div>
              </li>
            ))}
          </ol>
          <ShowMore shown={chainShown} total={v.data.records.length} onMore={() => setChainShown((n) => n + PAGE)} />
        </div> : <p className="text-sm text-ink-400">Not checked.</p>) : (
          <>
        {audit.loading ? <Spinner variant="list" rows={4} label="Loading audit log" /> : (
          <div className="lg:max-h-[32rem] lg:overflow-y-auto">
            {/* Phones: one compact block per event (action and who on top, time, then details in two lines; tap to see all). */}
            <ul className="divide-y divide-cream-300/60 sm:hidden">
              {(audit.data || []).map((a, i) => {
                const d = detailText(a.detail, openRow !== a.id)
                return (
                  <li key={a.id} className={`py-2.5 ${i >= auditShown ? 'hidden' : ''}`}>
                    <div className="flex items-baseline justify-between gap-3">
                      <code className="min-w-0 truncate text-xs text-ink-700">{a.action}</code>
                      <span className="shrink-0 text-xs text-ink-400">{a.actor_role}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-ink-400">{new Date(a.created_at).toLocaleString()}</p>
                    {d && <button type="button" onClick={() => setOpenRow(openRow === a.id ? null : a.id)} aria-expanded={openRow === a.id}
                      className={`mt-1 w-full break-words text-left text-xs text-ink-500 ${openRow === a.id ? '' : 'line-clamp-2'}`}>{d}</button>}
                  </li>
                )
              })}
            </ul>
            <ShowMore shown={auditShown} total={(audit.data || []).length} onMore={() => setAuditShown((n) => n + PAGE)} />
            <table className="hidden w-full text-sm sm:table">
              <thead><tr className="sticky top-0 bg-cream-50 text-left text-xs text-ink-400"><th className="py-2">When</th><th>Action</th><th>By</th><th>Details</th></tr></thead>
              <tbody>
                {(audit.data || []).map((a, i) => (
                  <tr key={a.id} className={`border-t border-cream-300/60 align-top ${i >= auditShown ? 'max-lg:hidden' : ''}`}>
                    <td className="py-2 pr-3 text-xs text-ink-400 whitespace-nowrap">{new Date(a.created_at).toLocaleString()}</td>
                    <td className="pr-3"><code className="text-xs">{a.action}</code></td>
                    <td className="pr-3 text-xs">{a.actor_role}</td>
                    <td className="text-xs text-ink-400 break-all">{detailText(a.detail)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
          </>
        )}
      </Records>
    </Wrap>
  )
}
