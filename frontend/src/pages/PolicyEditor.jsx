import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import PolicyCode from '../components/PolicyCode'
import AccessPermissions from './AccessPermissions'
import { api, fmtDate } from '../api'
import { Alert, ConfirmDialog, PageHeader, Section, Spinner, Tag, useAsync, useToast } from '../components/ui'
import { Icon } from '../components/NavIcon'

const CHEATSHEET = [
  ['group family = maria, jose;', 'Name a set of beneficiaries'],
  ['allow maria verbatim access to entries;', 'Grant a level: existence, summary or verbatim'],
  ['allow jose summary access to entries about "family" from 2015-01-01;', 'Filters: about, mentioning, from, until'],
  ['allow lina existence access to entries after 2030-01-01;', 'Release on a date…'],
  ['allow family verbatim access to entries after death;', '…or after the death trigger'],
  ['deny jose access to entries about "health";', 'Deny always wins over allow'],
  ['release letters to maria after death;', 'Open letters addressed to someone'],
]

// Rule kinds in plain words, each with its own colour.
const RULE_TAG = {
  grant: ['Allow', 'bg-sage-100 text-sage-600'], denial: ['Deny', 'bg-rose-100 text-rose-600'],
  group: ['Group', 'bg-cream-200 text-ink-600'], letterrelease: ['Letters', 'bg-[#2A2F24] text-bark-600'],
}
function RuleTag({ type }) {
  const [label, cls] = RULE_TAG[type] || [type, 'bg-cream-200 text-ink-600']
  return <span className={`inline-flex rounded-lg px-2 py-0.5 text-xs font-medium ${cls}`}>{label}</span>
}

export default function PolicyEditor() {
  const policy = useAsync(() => api('/api/policy'))
  const samples = useAsync(() => api('/api/policy/samples'))
  const [source, setSource] = useState('')
  const [result, setResult] = useState(null)
  const [tab, setTab] = useState('rules')
  // Two views of the same policy: the rules, and what they give each person (Access).
  const [params, setParams] = useSearchParams()
  const view = params.get('view') === 'access' ? 'access' : 'policy'
  const setView = (v) => setParams(v === 'access' ? { view: 'access' } : {}, { replace: true })
  const [msg, setMsg] = useState({})
  const [busy, setBusy] = useState(false)
  const [grammar, setGrammar] = useState('')
  const textRef = useRef(null)
  const [pendingSample, setPendingSample] = useState(null)
  const [leaveTo, setLeaveTo] = useState(null)  // a link clicked while there are unsaved changes
  const navigate = useNavigate()
  const toast = useToast()

  useEffect(() => { if (policy.data) setSource(policy.data.source) }, [policy.data])
  useEffect(() => {
    if (!policy.data) return
    const t = setTimeout(() => {
      api('/api/policy/validate', { method: 'POST', body: { source } }).then(setResult).catch((e) => setMsg({ kind: 'error', text: `We couldn't check your policy. ${e.message}` }))
    }, 350)
    return () => clearTimeout(t)
  }, [source, policy.data])

  // Unsaved changes: closing the tab asks (browser), and links inside MMK ask (our window).
  // The listeners stay on and read the latest state, so a click right after typing is caught too.
  const unsavedRef = useRef(false)
  unsavedRef.current = !!policy.data && source !== policy.data.source
  useEffect(() => {
    const onUnload = (e) => { if (unsavedRef.current) { e.preventDefault(); e.returnValue = '' } }
    const onClick = (e) => {
      if (!unsavedRef.current) return
      const a = e.target.closest?.('a[href]')
      if (!a || a.target === '_blank' || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return
      const url = new URL(a.href, window.location.href)
      if (url.origin !== window.location.origin || url.pathname === '/policy') return
      e.preventDefault(); e.stopPropagation()
      setLeaveTo(url.pathname + url.search)
    }
    window.addEventListener('beforeunload', onUnload)
    document.addEventListener('click', onClick, true)
    return () => { window.removeEventListener('beforeunload', onUnload); document.removeEventListener('click', onClick, true) }
  }, [])

  if (policy.loading) return <Spinner variant="page" rows={8} label="Loading your legacy policy" />
  if (policy.error) return <Alert>{policy.error}</Alert>
  const frozen = policy.data.frozen
  const dirty = source !== policy.data.source

  const save = async () => {
    setBusy(true); setMsg({})
    try {
      const r = await api('/api/policy', { method: 'PUT', body: { source } })
      toast(`Policy saved as version ${r.version}.`)
      policy.reload()
    } catch (e) { setMsg({ kind: 'error', text: e.message }) } finally { setBusy(false) }
  }
  const jumpTo = (line) => {
    const el = textRef.current
    if (!el) return
    const lines = source.split('\n')
    const start = lines.slice(0, line - 1).join('\n').length + (line > 1 ? 1 : 0)
    el.focus(); el.setSelectionRange(start, start + (lines[line - 1] || '').length)
    el.scrollTop = Math.max(0, (line - 3) * 24)
  }
  // Samples replace the whole policy: ask first when there are unsaved changes.
  const useSample = (s) => (dirty ? setPendingSample(s) : setSource(s.source))

  return (
    <>
      <PageHeader title="Legacy policy"
        meta={<><Tag tone="ink">Version {policy.data.version}</Tag>{frozen && <Tag tone="bark">Frozen</Tag>}</>}
        actions={!frozen && view === 'policy' && <>
          <button className="btn-secondary" disabled={!dirty} onClick={() => setSource(policy.data.source)}>Discard changes</button>
          <button className="btn-primary" disabled={busy || !dirty || !result?.ok} onClick={save}>{busy ? 'Saving…' : 'Save new version'}</button>
        </>} />
      <div role="tablist" aria-label="Legacy policy" className="mb-4 flex h-[38px] rounded-lg border border-cream-300 bg-cream-50 p-1 sm:inline-flex">
        {[['policy', 'Policy'], ['access', 'Access']].map(([v, label]) => (
          <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}
            className={`flex-1 rounded-md px-4 text-sm font-medium transition-colors sm:flex-none ${view === v ? 'bg-moss-200 text-moss-900' : 'text-ink-500 hover:bg-cream-200 hover:text-ink-700'}`}>{label}</button>
        ))}
      </div>
      {view === 'access' ? <AccessPermissions embedded /> : <>
      {frozen && <div className="mb-4"><Alert kind="warn">This policy is frozen.</Alert></div>}
      {msg.text && <div className="mb-4"><Alert kind={msg.kind} onClose={() => setMsg({})}>{msg.text}</Alert></div>}

      <div className="grid items-start gap-6 xl:grid-cols-5">
        <div className="min-w-0 xl:col-span-3">
          <Section title="Policy rules" bodyClassName="p-0"
            description={dirty ? 'Unsaved changes' : `Saved as version ${policy.data.version}`}
            actions={<span className="text-xs font-medium">{result ? (result.ok
              ? <span className="rounded-lg bg-sage-100 px-2.5 py-1 text-sage-600">Valid · {result.rules.length} rules</span>
              : <span className="rounded-lg bg-rose-100 px-2.5 py-1 text-rose-600">{result.errors.length} error{result.errors.length === 1 ? '' : 's'}</span>) : <span className="text-ink-400">Checking…</span>}</span>}>
            <PolicyCode ref={textRef} value={source} onChange={setSource} readOnly={frozen}
              errorLines={(result?.errors || []).map((e) => e.line)} />
          </Section>
          {result && (result.errors.length > 0 || result.warnings.length > 0) && (
            <div className="mt-4 space-y-2">
              {result.errors.map((e, i) => (
                <button key={i} onClick={() => jumpTo(e.line)} className="block w-full text-left"><Alert>Line {e.line}: {e.message}</Alert></button>
              ))}
              {result.warnings.map((w, i) => (
                <button key={`w${i}`} onClick={() => jumpTo(w.line)} className="block w-full text-left"><Alert kind="warn">Line {w.line}: {w.message}</Alert></button>
              ))}
            </div>
          )}
        </div>

        <div className="min-w-0 space-y-6 xl:col-span-2">
          <Section bodyClassName="p-5">
            <div role="tablist" className="mb-4 flex rounded-xl border border-cream-300 bg-cream-100 p-1 text-sm">
              {[['rules', 'Rules'], ['prolog', 'Prolog'], ['help', 'Syntax'], ['history', 'History']].map(([k, l]) => (
                <button key={k} role="tab" aria-selected={tab === k} onClick={() => { setTab(k); if (k === 'help' && !grammar) api('/api/policy/grammar').then((g) => setGrammar(g.ebnf)) }}
                  className={`flex-1 rounded-lg px-2 py-1.5 font-medium transition ${tab === k ? 'bg-moss-200 text-moss-900' : 'text-ink-500 hover:bg-cream-200'}`}>{l}</button>
              ))}
            </div>
            {/* Each tab's content scrolls inside this box (phones too), so the page stays short. */}
            <div className="max-h-[24rem] overflow-y-auto pr-1 lg:max-h-[28rem]">
            {tab === 'rules' && (result?.rules?.length ? (
              <ol className="space-y-2.5 text-sm">{result.rules.map((r, i) => (
                <li key={i} className="flex gap-3"><span className="w-8 shrink-0 pt-0.5 font-mono text-xs text-ink-400">L{r.line}</span><span><RuleTag type={r.type} /> {r.text}</span></li>
              ))}</ol>) : <p className="text-sm text-ink-400">No rules. Everything is private.</p>)}
            {tab === 'prolog' && <pre className="overflow-x-auto whitespace-pre-wrap rounded-xl bg-ink-800 p-4 text-xs text-ink-600">{(result?.prolog || []).join('\n') || '% no facts'}</pre>}
            {tab === 'help' && (
              <div className="space-y-3 text-sm">
                <p className="flex flex-wrap items-center gap-1.5">Handles: {policy.data.handles.length ? policy.data.handles.map((h) => <Tag key={h} tone="ink">{h}</Tag>) : <Link className="underline" to="/beneficiaries">add beneficiaries</Link>}</p>
                {CHEATSHEET.map(([code]) => (
                  <code key={code} className="block rounded-lg bg-cream-200 px-2 py-1 text-xs">{code}</code>
                ))}
                {grammar && <details><summary className="cursor-pointer text-bark-500">Grammar (EBNF)</summary><pre className="mt-2 overflow-auto whitespace-pre-wrap text-xs">{grammar}</pre></details>}
              </div>
            )}
            {tab === 'history' && (policy.data.history.length ? (
              <ul className="divide-y divide-cream-200 text-sm">{policy.data.history.map((h) => (
                <li key={h.version} className="flex justify-between py-2"><span className="font-medium">Version {h.version}</span><span className="text-ink-400">{fmtDate(h.created_at)}</span></li>
              ))}</ul>) : <p className="text-sm text-ink-400">Not saved yet.</p>)}
            </div>
          </Section>
          {!frozen && (
            <Section title="Samples">
              <div className="grid gap-2">
                {samples.data?.map((s) => (
                  <button key={s.file} className="btn-secondary w-full justify-between text-left" onClick={() => useSample(s)}>{s.name}<span className="text-ink-400"><Icon name="arrow-right" size={14} /></span></button>
                ))}
              </div>
            </Section>
          )}
        </div>
      </div>
      </>}
      <ConfirmDialog open={!!pendingSample} title="Replace your rules?" confirmLabel="Replace" cancelLabel="Keep my rules"
        onConfirm={() => { setSource(pendingSample.source); setPendingSample(null) }} onCancel={() => setPendingSample(null)}>
        Your unsaved changes will be replaced by “{pendingSample?.name}”.
      </ConfirmDialog>
      <ConfirmDialog open={!!leaveTo} danger title="Discard changes?" confirmLabel="Discard" cancelLabel="Keep editing"
        onConfirm={() => { const to = leaveTo; setLeaveTo(null); setSource(policy.data.source); setTimeout(() => navigate(to), 0) }} onCancel={() => setLeaveTo(null)}>
        Your changes to the legacy policy haven’t been saved.
      </ConfirmDialog>
    </>
  )
}
