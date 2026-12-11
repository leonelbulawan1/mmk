import { Link, useNavigate } from 'react-router-dom'
import { fmtWhen } from '../api'
import { useAuth } from '../auth'
import { AuthShell } from '../pages/Login'

// The prototype's two access states. Access Denied: an area this account cannot open (whole screen,
// like Sign In). Release Date Not Reached: one of the person's letters that has not opened yet.

export function AccessDenied() {
  const { logout } = useAuth()
  const navigate = useNavigate()
  return (
    <AuthShell eyebrow="MMK / Access state" tagline="/beneficiaries" title="Access Denied">
      <p className="text-ink-600">This account can’t access this area.</p>
      <button type="button" className="btn-primary mt-8 w-full justify-start px-4" onClick={() => { logout(); navigate('/login', { replace: true }) }}>
        Return to Sign In
      </button>
    </AuthShell>
  )
}

export function ReleaseNotReached({ opensOn, opensTime }) {
  return (
    <div className="max-w-xl fade-in">
      <p className="eyebrow mb-3">MMK / Access state</p>
      <h1 className="text-3xl font-semibold leading-tight">Release Date Not Reached</h1>
      <p className="mt-8 text-ink-600">This letter isn’t available yet.</p>
      {opensOn && <p className="mt-2 text-sm text-ink-500">Opens {fmtWhen(opensOn, opensTime)}</p>}
      <Link to="/letters" className="btn-primary mt-8 w-full justify-start px-4">Back to Letters</Link>
    </div>
  )
}
