import { useState, type FormEvent } from 'react'
import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { getSupabaseClient } from '@/lib/supabase/client'

export function ForgotPasswordDialog({ initialIdentity, workspace, onClose }: { initialIdentity: string; workspace: 'admin' | 'crm'; onClose: () => void }) {
  const [email, setEmail] = useState(initialIdentity)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  if (workspace === 'crm') return <Dialog title="Password help" onClose={onClose}><div className="auth-dialog-copy"><p>Contact your workspace administrator to reset your sign-in password. No email is sent from this screen.</p><Button onClick={onClose}>Back to sign in</Button></div></Dialog>
  async function submit(event: FormEvent) {
    event.preventDefault()
    const configured = import.meta.env['VITE_ADMIN_RESET_URL'] as string | undefined
    const redirectTo = configured || (window.location.hostname === 'localhost' ? 'http://localhost:3000/reset-password' : '')
    if (!redirectTo) { setError('Admin reset URL is not configured for this deployment.'); return }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { setError('Enter a valid email address.'); return }
    setBusy(true); setError('')
    const result = await getSupabaseClient().auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo })
    setBusy(false)
    if (result.error) { setError('Unable to request a reset link. Try again later.'); return }
    setSent(true)
  }
  return <Dialog title="Reset Admin password" onClose={onClose}><form className="auth-dialog-copy" onSubmit={submit}>
    <p>Zippy Laundromat will send a password reset link to your Admin email.</p>
    <label htmlFor="admin-reset-email">Admin email</label><input id="admin-reset-email" type="email" required autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} />
    {error && <p role="alert">{error}</p>}{sent && <p role="status">If this account can receive email, check your inbox for the reset link.</p>}
    <Button type="submit" disabled={busy || sent}>{busy ? 'Sending…' : 'Send reset link'}</Button>
  </form></Dialog>
}
