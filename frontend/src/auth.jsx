import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { api, tokenStore, draftStore } from './api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  // Restores the session from the saved token. Only a rejected token (401/403) signs the person out.
  // If the server is waking up or the network drops (no answer, 502/503/504), the token is kept and
  // we try again for up to two minutes, so "Keep me signed in" survives a sleeping server.
  const refresh = useCallback(async () => {
    if (!tokenStore.get()) { setUser(null); setLoading(false); return }
    const until = Date.now() + 120_000
    for (let wait = 2000; ; wait = Math.min(wait * 1.5, 8000)) {
      try { setUser(await api('/api/auth/me')); break } catch (e) {
        const temporary = [0, 408, 429, 500, 502, 503, 504].includes(e?.status)
        if (!temporary || !tokenStore.get() || Date.now() + wait > until) { setUser(null); break }
        await new Promise((r) => setTimeout(r, wait))
      }
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    refresh()
    const onLogout = () => setUser(null)
    window.addEventListener('alaala:logout', onLogout)
    return () => window.removeEventListener('alaala:logout', onLogout)
  }, [refresh])

  const accept = ({ token, user, remember }) => { tokenStore.set(token, !!remember); setUser(user); return user }
  const login = async (email, password, remember = false) =>
    accept(await api('/api/auth/login', { method: 'POST', body: { email, password, remember } }))
  // Registration does not sign in: the email must be verified first (see VerifyEmail).
  const register = async (body) => api('/api/auth/register', { method: 'POST', body })
  const activate = async (body) => accept(await api('/api/auth/activate', { method: 'POST', body }))
  const logout = () => { draftStore.clearAll(); tokenStore.set(null); setUser(null) }

  return (
    <AuthContext.Provider value={{ user, setUser, loading, login, register, activate, accept, logout, refresh }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
