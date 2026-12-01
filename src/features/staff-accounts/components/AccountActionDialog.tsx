import { useState, type FormEvent } from 'react'
import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { DetailList } from '@/components/admin/Primitives'
import { useStaffAccounts } from '../context/StaffAccountsContext'
import { DemoPasswordField } from './DemoPasswordField'
import type { AccountEmail, StaffAccount } from '../types'
export function AccountActionDialog({ account, action, onClose, onReset }: { account: StaffAccount; action: 'deactivate' | 'reset'; onClose: () => void; onReset: (email: AccountEmail) => void }) {
  const store = useStaffAccounts(), [password, setPassword] = useState(''), [error, setError] = useState('')
  function submit(event: FormEvent) {
    event.preventDefault()
    if (action === 'deactivate') { const result = store.deactivate(account.id); if (result) setError(result); else onClose(); return }
    const result = store.resetPassword(account.id, password)
    if (result.error) setError(result.error); else if (result.preview) onReset(result.preview)
  }
  return <Dialog title={action === 'deactivate' ? 'Deactivate staff account?' : 'Reset demo password'} onClose={onClose} className="admin-dialog"><form className="admin-dialog-body" onSubmit={submit}>
    <DetailList items={[["Staff member", account.name], ['Email', account.email]]} />
    {action === 'deactivate' ? <p>This marks the demo account inactive. Its account history and staff records remain available. You can reactivate it through Edit.</p> : <><p>Create a replacement sample credential and preview its email. No email is sent and no live login credentials change.</p><DemoPasswordField value={password} onChange={setPassword} /></>}
    {error && <p className="admin-form-error" role="alert">{error}</p>}<div className="admin-form-actions"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit">{action === 'deactivate' ? 'Deactivate account' : 'Reset & preview email'}</Button></div>
  </form></Dialog>
}
