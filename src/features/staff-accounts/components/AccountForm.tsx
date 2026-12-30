import { AdminSkeleton } from '@/components/admin/Primitives'
import { useState, type FormEvent } from 'react'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/admin/Primitives'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useStaffAccounts } from '../context/StaffAccountsContext'
import { AccountPasswordField } from './AccountPasswordField'
import type { StaffAccount, AccountInput, AccountEmail } from '../types'
import '@/features/branches/styles/branch-forms.css'
export function AccountForm({ account, onClose, onSaved }: { account: StaffAccount | null; onClose: () => void; onSaved: (email: AccountEmail) => void }) {
  const admin = useAdmin(), store = useStaffAccounts()
  const [input, setInput] = useState<AccountInput>(() => account ? { ...account, branchIds: [...account.branchIds] } : { id: '', name: '', email: '', roleId: store.roles[0]?.id ?? '', branchIds: admin.branchId !== 'all' ? [admin.branchId] : [], workspace: 'CRM', status: 'Active' })
  const [password, setPassword] = useState(''), [error, setError] = useState(''), [query, setQuery] = useState('')
  const branches = admin.state.branches.filter(branch => `${branch.name} ${branch.city} ${branch.code}`.toLowerCase().includes(query.trim().toLowerCase()))
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!input.branchIds.length) { setError('Choose at least one branch.'); return }
    const result = await store.save(input, password)
    if (result.error) setError(result.error)
    else if (result.preview) { setPassword(''); onSaved(result.preview) }
  }
  return <Dialog title={account ? 'Edit CRM Account' : 'Create CRM Account'} onClose={() => { if (!store.saving) onClose() }} className="admin-dialog accounts-compact-dialog">
    <form className="admin-dialog-body" onSubmit={event => void submit(event)}>
      <fieldset disabled={store.saving} className="accounts-form-fields">
      <div className="admin-form-grid">
        <Field label="Full name"><input autoFocus required minLength={2} maxLength={80} autoComplete="name" value={input.name} onChange={event => setInput({ ...input, name: event.target.value })} /></Field>
        <Field label="Work email"><input required type="email" readOnly={!!account} maxLength={254} autoComplete="email" value={input.email} onChange={event => setInput({ ...input, email: event.target.value })} /></Field>
        <Field label="CRM role"><select required value={input.roleId} onChange={event => setInput({ ...input, roleId: event.target.value })}><option value="">Choose a role</option>{store.roles.map(role => <option key={role.id} value={role.id}>{role.name}</option>)}</select></Field>
        {account && <Field label="Account status"><select value={input.status} onChange={event => setInput({ ...input, status: event.target.value as AccountInput['status'] })}><option>Active</option><option>Inactive</option></select></Field>}
      </div>
      <fieldset className="accounts-branch-picker"><legend>Assigned branches · {input.branchIds.length} selected</legend>
        <input type="search" aria-label="Search branches by name, city or code" placeholder="Search branch, city or code…" value={query} onChange={event => setQuery(event.target.value)} />
        {admin.branchesLoading ? <AdminSkeleton variant="table" /> : admin.branchesError ? <p role="alert">{admin.branchesError}</p> : <div className="accounts-branch-results">{branches.map(branch => <label key={branch.id}><input type="checkbox" checked={input.branchIds.includes(branch.id)} disabled={branch.status !== 'Active' && !input.branchIds.includes(branch.id)} onChange={event => setInput({ ...input, branchIds: event.target.checked ? [...input.branchIds, branch.id] : input.branchIds.filter(id => id !== branch.id) })} /><span>{branch.name}<small>{branch.code} · {branch.city}{branch.status !== 'Active' ? ' · paused' : ''}</small></span><small>Managers: {branch.manager || 'Unassigned'}</small></label>)}{!branches.length && <p>No matching branches.</p>}</div>}
      </fieldset>
      {!account && <AccountPasswordField value={password} onChange={setPassword} />}
      </fieldset>
      {(error || store.error) && <p className="admin-form-error" role="alert">{error || store.error}</p>}
      <div className="admin-form-actions"><Button variant="secondary" disabled={store.saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={store.saving || admin.branchesLoading || !!admin.branchesError || store.loading}>{store.saving ? 'Saving…' : account ? 'Save account' : 'Create & preview email'}</Button></div>
    </form>
  </Dialog>
}
