import { useState, type FormEvent } from 'react'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { DetailList } from '@/components/admin/Primitives'
import { useStaffAccounts } from '../context/StaffAccountsContext'
import { AccountPasswordField } from './AccountPasswordField'
import type { AccountEmail, StaffAccount } from '../types'
export function AccountActionDialog({ account, action, onClose, onReset }: { account: StaffAccount; action: 'deactivate' | 'reset'; onClose: () => void; onReset: (email: AccountEmail) => void }) {
  const store = useStaffAccounts(), [password, setPassword] = useState(''), [error, setError] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (action === 'deactivate') { const result = await store.deactivate(account.id); if (result) setError(result); else onClose(); return }
    const result = await store.resetPassword(account.id, password)
    if (result.error) setError(result.error); else if (result.preview) { setPassword(''); onReset(result.preview) }
  }
  return <Dialog title={action === 'deactivate' ? 'Deactivate CRM account?' : 'Reset password'} onClose={() => { if (!store.saving) onClose() }} className="admin-dialog"><form className="admin-dialog-body" onSubmit={event => void submit(event)}>
    <DetailList items={[["Staff member", account.name], ['Email', account.email]]} />
    {action === 'deactivate' ? <p>This marks the account inactive. Its account history and staff records remain available. You can reactivate it through Edit.</p> : <><p>Set a replacement sign-in password. The email preview contains no password, and no email is sent.</p><AccountPasswordField value={password} onChange={setPassword} /></>}
    {error && <p className="admin-form-error" role="alert">{error}</p>}<div className="admin-form-actions"><Button variant="secondary" disabled={store.saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={store.saving}>{action === 'deactivate' ? 'Deactivate account' : 'Reset & preview email'}</Button></div>
  </form></Dialog>
}
