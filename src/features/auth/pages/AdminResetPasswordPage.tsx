import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/Button'
import { getSupabaseClient } from '@/lib/supabase/client'
import '../styles/login.css'

export function AdminResetPasswordPage() {
  const [ready, setReady] = useState(false)
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  useEffect(() => {
    let active = true
    async function accept() {
      const client = getSupabaseClient()
      const query = new URLSearchParams(window.location.search)
      const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''))
      const code = query.get('code')
      const tokenHash = query.get('token_hash')
      const result = code ? await client.auth.exchangeCodeForSession(code)
        : tokenHash ? await client.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' })
        : hash.get('type') === 'recovery' && hash.get('access_token') && hash.get('refresh_token')
          ? await client.auth.setSession({ access_token: hash.get('access_token')!, refresh_token: hash.get('refresh_token')! })
          : null
      window.history.replaceState(null, '', window.location.pathname)
      if (active) { if (result?.error || !result?.data.session) setError('This reset link is invalid or expired. Request a new link.'); else setReady(true) }
    }
    void accept(); return () => { active = false }
  }, [])
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (password !== confirm || password.length < 12 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) { setError('Use at least 12 characters with a letter and number, and match both fields.'); return }
    setBusy(true); setError('')
    const client = getSupabaseClient()
    const updated = await client.auth.updateUser({ password })
    if (updated.error) { setError('Unable to reset password. Request a new link and try again.'); setBusy(false); return }
    const signedOut = await client.auth.signOut({ scope: 'global' })
    if (signedOut.error) { setError('Password changed. Sign out of all devices before continuing.'); setBusy(false); return }
    setDone(true); setPassword(''); setConfirm(''); setBusy(false)
  }
  return <div className="login-layout"><section className="login-panel"><div className="login-main"><div className="login-heading"><p className="login-eyebrow">ZIPPY LAUNDROMAT ADMIN</p><h1>Reset password</h1><p>Choose a new password for your Admin account.</p></div>
    {ready && !done && <form className="login-form" onSubmit={submit}><label>New password<input type="password" autoComplete="new-password" minLength={12} required value={password} onChange={event => setPassword(event.target.value)} /></label><label>Confirm password<input type="password" autoComplete="new-password" minLength={12} required value={confirm} onChange={event => setConfirm(event.target.value)} /></label><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save new password'}</Button></form>}
    {error && <p role="alert">{error}</p>}{done && <p role="status">Password updated. Sign in with your new password.</p>}<Link to="/login">Back to sign in</Link>
  </div></section></div>
}
