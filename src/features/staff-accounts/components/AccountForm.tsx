import { useState, type FormEvent } from 'react'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/admin/Primitives'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useManagement } from '@/features/management/context/ManagementContext'
import { text } from '@/features/management/types'
import { useStaffAccounts } from '../context/StaffAccountsContext'
import { DemoPasswordField } from './DemoPasswordField'
import type { StaffAccount, AccountInput, AccountEmail } from '../types'
export function AccountForm({ account, onClose, onSaved }: { account: StaffAccount | null; onClose: () => void; onSaved: (email: AccountEmail) => void }) {
  const admin = useAdmin(), management = useManagement(), store = useStaffAccounts()
  const [input, setInput] = useState<AccountInput>(() => account ? { ...account, branchIds: [...account.branchIds] } : { id: '', name: '', email: '', roleId: management.state.records.permissions.find(role => text(role, 'status') === 'Active' && !role['protected'])?.id ?? '', branchIds: admin.branchId !== 'all' && admin.state.branches.some(branch => branch.id === admin.branchId && branch.status === 'Active') ? [admin.branchId] : [], workspace: 'CRM', status: 'Active' })
  const [password, setPassword] = useState(''), [error, setError] = useState('')
  function submit(event: FormEvent) { event.preventDefault(); const result = store.save(input, password); if (result.error) setError(result.error); else if (result.preview) onSaved(result.preview) }
  return <Dialog title={account ? 'Edit staff account' : 'Create CRM staff account'} onClose={onClose} className="admin-dialog">
    <form className="admin-dialog-body" onSubmit={submit}>
      <p>Assign a workspace, role and branches. Account access is simulated; the existing login flow stays unchanged.</p>
      <div className="admin-form-grid">
        <Field label="Full name"><input autoFocus required minLength={2} maxLength={80} autoComplete="name" value={input.name} onChange={event => setInput({ ...input, name: event.target.value })} /></Field>
        <Field label="Work email"><input required type="email" maxLength={254} autoComplete="email" value={input.email} onChange={event => setInput({ ...input, email: event.target.value })} /></Field>
        <Field label="Role"><select required value={input.roleId} onChange={event => setInput({ ...input, roleId: event.target.value })}><option value="">Choose a role</option>{management.state.records.permissions.map(role => <option key={role.id} value={role.id} disabled={text(role, 'status') !== 'Active'}>{text(role, 'name')}{text(role, 'status') !== 'Active' ? ' · inactive' : ''}</option>)}</select></Field>
        <Field label="Workspace"><select value={input.workspace} onChange={event => setInput({ ...input, workspace: event.target.value as AccountInput['workspace'] })}><option>CRM</option><option>Admin + CRM</option></select></Field>
        {account && <Field label="Account status"><select value={input.status} onChange={event => setInput({ ...input, status: event.target.value as AccountInput['status'] })}><option>Active</option><option>Inactive</option></select></Field>}
      </div>
      <fieldset className="accounts-branches"><legend>Assigned branches <span>· select at least one</span></legend>{admin.state.branches.map(branch => <label key={branch.id}><input type="checkbox" checked={input.branchIds.includes(branch.id)} disabled={branch.status !== 'Active' && !input.branchIds.includes(branch.id)} onChange={event => setInput({ ...input, branchIds: event.target.checked ? [...input.branchIds, branch.id] : input.branchIds.filter(id => id !== branch.id) })} /><span>{branch.name}<small>{branch.city}{branch.status !== 'Active' ? ' · paused' : ''}</small></span></label>)}</fieldset>
      {!account ? <DemoPasswordField value={password} onChange={setPassword} /> : <p className="admin-callout">Use Reset password from the account’s actions to create a new credential.</p>}
      {error && <p className="admin-form-error" role="alert">{error}</p>}
      <div className="admin-form-actions"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit">{account ? 'Save account' : 'Create & preview email'}</Button></div>
    </form>
  </Dialog>
}
