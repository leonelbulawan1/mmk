// Day number over month (and year, where the group doesn't already say it), at the start of a row.
export default function DateLead({ iso, year }) {
  const d = new Date(iso + 'T00:00')
  return (
    <div className="w-10 shrink-0 text-center" aria-hidden>
      <p className="text-2xl font-semibold leading-none text-ink-700">{d.getDate()}</p>
      <p className="mt-1 text-[11px] font-medium uppercase tracking-wider text-bark-500">{d.toLocaleString('en', { month: 'short' })}</p>
      {year && <p className="text-[11px] leading-tight text-ink-400">{d.getFullYear()}</p>}
    </div>
  )
}
