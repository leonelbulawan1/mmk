import { useParams } from 'react-router-dom'
import { api, fmtDate } from '../api'
import { ReleaseNotReached } from '../components/AccessState'
import { Alert, Spinner, useAsync } from '../components/ui'

// One letter for its recipient. Not open yet: Release Date Not Reached (the prototype's flow).
export default function LetterView() {
  const { id } = useParams()
  const letter = useAsync(() => api(`/api/letters/${id}`), [id])
  if (letter.loading) return <Spinner variant="text" label="Loading letter" />
  if (letter.errorStatus === 423) return <ReleaseNotReached opensOn={letter.errorDetail?.opens_on} opensTime={letter.errorDetail?.opens_time} />
  if (letter.error) return <Alert>{letter.error}</Alert>
  const l = letter.data
  return (
    <article className="card mx-auto max-w-3xl p-8 sm:p-12 fade-in">
      <p className="eyebrow">MMK / Beneficiary</p>
      <p className="mt-4 text-sm font-medium text-bark-500">{fmtDate(l.date)}</p>
      <h1 className="mt-1 text-2xl font-semibold">{l.title}</h1>
      <p className="paper-lines mt-6 whitespace-pre-wrap text-lg text-ink-600">{l.text}</p>
    </article>
  )
}
