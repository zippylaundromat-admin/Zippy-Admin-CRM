import { useState, type FormEvent } from 'react'
import { Panel, Field } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { getSupabaseClient } from '@/lib/supabase/client'
import { useAdmin } from '@/features/admin/context/AdminContext'

export function AdminCredentialsPanel() {
  const admin = useAdmin()
  const [currentPassword, setCurrentPassword] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  function showError(message: string) { setError(message); admin.notify(message) }
  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    if (!currentPassword || (!email.trim() && !password) || (password && (password !== confirm || password.length < 12))) {
      showError('Enter your current password and a valid new email or matching new password of at least 12 characters.'); return
    }
    setBusy(true); setError('')
    const client = getSupabaseClient()
    const result = await client.functions.invoke('admin-self-credentials', { body: { current_password: currentPassword, new_email: email.trim(), new_password: password, confirm_password: confirm } })
    setCurrentPassword(''); setPassword(''); setConfirm('')
    if (result.error || result.data?.ok !== true) {
      let serverMessage = result.data?.error as string | undefined
      if (result.error?.context instanceof Response) {
        const body = await result.error.context.clone().json().catch(() => null) as { error?: string } | null
        serverMessage = body?.error || serverMessage
      }
      showError(serverMessage === 'Current password is incorrect.' ? 'Incorrect current password' : serverMessage || 'Unable to update credentials. Please try again.')
      setBusy(false); return
    }
    await client.auth.signOut({ scope: 'local' })
    window.location.assign('/login')
  }
  return <Panel title="Change email and password"><form className="m3-form-body admin-form-grid" onSubmit={save}>
    <Field label="Current password"><input type="password" autoComplete="current-password" required value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} /></Field>
    <Field label="New email"><input type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} /></Field>
    <Field label="New password"><input type="password" autoComplete="new-password" minLength={12} value={password} onChange={event => setPassword(event.target.value)} /></Field>
    <Field label="Confirm new password"><input type="password" autoComplete="new-password" value={confirm} onChange={event => setConfirm(event.target.value)} /></Field>
    <p className="admin-callout admin-full-field">Saving credentials ends all Admin sessions. Sign in again with the new credentials.</p>
    {error && <p className="admin-form-error admin-full-field" role="alert">{error}</p>}
    <div className="admin-form-actions admin-full-field"><Button type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save credentials'}</Button></div>
  </form></Panel>
}
