import { AdminSkeleton } from '@/components/admin/Primitives'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { PageHeading, Panel, MetricCard, SearchBox, StatusBadge, Avatar } from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { useStaffAccounts } from '../context/StaffAccountsContext'
import { AccountForm } from '../components/AccountForm'
import { AccountActionDialog } from '../components/AccountActionDialog'
import { AccountEmailPreview } from '../components/AccountEmailPreview'
import type { StaffAccount, AccountEmail } from '../types'
type Selection = { kind: 'create' } | { kind: 'edit' | 'reset' | 'deactivate'; id: string } | null
export function StaffAccountsPage() {
  const admin = useAdmin(), store = useStaffAccounts()
  const [query, setQuery] = useState(''), [status, setStatus] = useState('all'), [roleId, setRoleId] = useState('all'), [selection, setSelection] = useState<Selection>(null), [email, setEmail] = useState<AccountEmail | null>(null)
  useEffect(() => { const reset = () => { setSelection(null); setEmail(null); setQuery(''); setStatus('all'); setRoleId('all') }; window.addEventListener('zippy:management-reset', reset); return () => window.removeEventListener('zippy:management-reset', reset) }, [])
  const scoped = store.accounts.filter(account => admin.branchId === 'all' || account.branchIds.includes(admin.branchId))
  const roleName = (account: StaffAccount) => store.roles.find(role => role.id === account.roleId)?.name ?? 'Role unavailable'
  const rows = scoped.filter(account => (status === 'all' || account.status === status) && (roleId === 'all' || account.roleId === roleId) && `${account.name} ${account.email} ${account.id} ${roleName(account)} ${account.workspace}`.toLowerCase().includes(query.trim().toLowerCase()))
  const selected = selection && selection.kind !== 'create' ? store.accounts.find(account => account.id === selection.id) : undefined
  function preview(value: AccountEmail) { setSelection(null); setEmail(value) }
  const columns: Column<StaffAccount>[] = [
    { key: 'name', label: 'CRM account', sortValue: account => account.name, render: account => <div className="accounts-person"><Avatar name={account.name} /><span><strong>{account.name}</strong><small>{account.email}</small><small>{account.id}</small></span></div> },
    { key: 'role', label: 'CRM role', render: account => <span className="admin-cell-stack"><strong>{roleName(account)}</strong></span> },
    { key: 'branches', label: 'Assigned branches', render: account => <div className="accounts-branch-links">{account.branchIds.map(id => <Link key={id} to={`/branches/${id}`}>{admin.state.branches.find(branch => branch.id === id)?.name ?? id}</Link>)}</div> },
    { key: 'status', label: 'Status', sortValue: account => account.status, render: account => <StatusBadge status={account.status} /> },
    { key: 'actions', label: 'Actions', render: account => <div className="accounts-row-actions"><button type="button" onClick={() => setSelection({ kind: 'edit', id: account.id })} aria-label={`Edit ${account.name}`}>Edit</button><button type="button" onClick={() => setEmail(store.emailFor(account))} aria-label={`Preview account email for ${account.name}`}>Email preview</button><button type="button" disabled={account.status === 'Inactive'} onClick={() => setSelection({ kind: 'reset', id: account.id })} aria-label={`Reset password for ${account.name}`}>Reset password</button><button type="button" disabled={account.status === 'Inactive'} onClick={() => setSelection({ kind: 'deactivate', id: account.id })} aria-label={`Deactivate ${account.name}`}>Deactivate</button></div> },
  ]
  return <>
    <PageHeading eyebrow="PEOPLE & WORKSPACE ACCESS" title="CRM Accounts" description="Manage CRM sign-in accounts and their assigned branches." actions={<Button disabled={store.loading || !!store.error} onClick={() => setSelection({ kind: 'create' })}><Icon name="plus" size={18} />Create CRM Account</Button>} />
    <div className="accounts-metrics"><MetricCard label="CRM accounts" value={scoped.length} note="Within the selected branch scope" icon="users" /><MetricCard label="Active accounts" value={scoped.filter(account => account.status === 'Active').length} note="Enabled in this workspace" icon="shield" tone="pink" /><MetricCard label="Inactive accounts" value={scoped.filter(account => account.status === 'Inactive').length} note="Reactivate through Edit account" icon="user" /></div>
    <Panel title="Your team, connected" description="Accounts can access only their assigned branches.">
      <div className="accounts-filters"><SearchBox label="Search CRM accounts" placeholder="Search name, email or role…" value={query} onChange={setQuery} /><label>Status<select value={status} onChange={event => setStatus(event.target.value)}><option value="all">All statuses</option><option>Active</option><option>Inactive</option></select></label><label>Role<select value={roleId} onChange={event => setRoleId(event.target.value)}><option value="all">All roles</option>{store.roles.map(role => <option key={role.id} value={role.id}>{role.name}</option>)}</select></label></div>
      <DataTable<StaffAccount> rows={rows} columns={columns} label="CRM accounts and branch assignments" />
    </Panel>
    {store.loading && <AdminSkeleton variant="table" />}
    {store.error && <p role="alert">{store.error} <button type="button" onClick={() => void store.refresh()}>Retry</button></p>}
    {selection?.kind === 'create' && <AccountForm account={null} onClose={() => setSelection(null)} onSaved={preview} />}
    {selection?.kind === 'edit' && selected && <AccountForm key={selected.id} account={selected} onClose={() => setSelection(null)} onSaved={preview} />}
    {(selection?.kind === 'reset' || selection?.kind === 'deactivate') && selected && <AccountActionDialog account={selected} action={selection.kind} onClose={() => setSelection(null)} onReset={preview} />}
    {email && <AccountEmailPreview email={email} onClose={() => setEmail(null)} />}
  </>
}
