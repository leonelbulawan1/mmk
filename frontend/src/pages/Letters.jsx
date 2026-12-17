import { Link } from 'react-router-dom'
import { api, fmtDate, fmtWhen } from '../api'
import { Alert, Empty, PageHeader, Spinner, useAsync } from '../components/ui'

// The recipient's letters: released ones in full, and the ones still to open (title and when).
export default function Letters() {
  const letters = useAsync(() => api('/api/letters'))
  const upcoming = useAsync(() => api('/api/letters/upcoming'))
  const later = upcoming.data || []
  return (
    <>
      <PageHeader title="Letters" />
      {letters.loading ? <Spinner variant="list" label="Loading letters" /> : letters.error ? <Alert>{letters.error}</Alert> : !letters.data.length && !later.length ? (
        <Empty fill title="No letters yet" />
      ) : (
        <div className="mx-auto max-w-3xl space-y-8">
          {later.length > 0 && (
            <section aria-labelledby="later-h">
              <h2 id="later-h" className="eyebrow mb-2">Not yet open</h2>
              <ul className="card divide-y divide-cream-300 p-0">
                {later.map((l) => (
                  <li key={l.entry_id}>
                    <Link to={`/letters/${l.entry_id}`} className="flex items-center justify-between gap-4 px-5 py-4 hover:bg-cream-200/60">
                      <span className="truncate font-medium text-ink-700">{l.title}</span>
                      <span className="shrink-0 text-sm text-ink-500">{l.opens_on ? `Opens ${fmtWhen(l.opens_on, l.opens_time)}` : 'Opens later'}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {letters.data.map((l) => (
            <article key={l.entry_id} className="card p-8 sm:p-12 fade-in">
              <p className="text-sm font-medium text-bark-500">{fmtDate(l.date)}</p>
              <h2 className="mt-1 text-xl font-semibold">{l.title}</h2>
              <p className="paper-lines mt-6 whitespace-pre-wrap text-lg text-ink-600">{l.text}</p>
            </article>
          ))}
        </div>
      )}
    </>
  )
}
