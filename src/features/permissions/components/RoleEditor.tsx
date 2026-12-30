import { useRef, useState, type FormEvent } from 'react'
import { Dialog } from '@/components/admin/AdminDialog'
import { Field } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { saveAccessRole, type AccessRole, type RoleGrant } from '../data/rolesRepository'

const modules = ['dashboard', 'customers', 'orders', 'billing', 'tracking', 'delivery', 'payments', 'wallet', 'collections', 'expenses', 'staff', 'payroll', 'kyc', 'privacy', 'inventory', 'offers', 'reports', 'tasks', 'franchise', 'permissions', 'audit', 'settings', 'service_desk', 'staff_accounts', 'content', 'branches', 'catalog']
const actions = ['view', 'manage', 'approve', 'pay', 'refund', 'adjust', 'reconcile', 'export', 'manage_access']

export function RoleEditor({ role, initialStatus, onClose, onSaved }: { role: AccessRole | null; initialStatus?: AccessRole['status']; onClose: () => void; onSaved: () => void }) {
  const [code, setCode] = useState(role?.code ?? '')
  const [name, setName] = useState(role?.name ?? '')
  const [description, setDescription] = useState(role?.description ?? '')
  const [status, setStatus] = useState<AccessRole['status']>(initialStatus ?? role?.status ?? 'active')
  const [grants, setGrants] = useState<RoleGrant[]>(role?.grants ?? [])
  const workspace: RoleGrant['workspace'] = 'admin'
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false), [error, setError] = useState('')
  const pending = useRef(false)
  const selected = (module: string, action: string) => grants.some(grant => grant.workspace === workspace && grant.module === module && grant.action === action)
  const toggle = (module: string, action: string) => {
    setGrants(previous => previous.some(grant => grant.workspace === workspace && grant.module === module && grant.action === action)
      ? previous.filter(grant => !(grant.workspace === workspace && grant.module === module && grant.action === action))
      : [...previous, { workspace, module, action }])
    setError('')
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (pending.current) return
    pending.current = true; setSaving(true); setError('')
    try { await saveAccessRole({ role, code, name, description, status, grants, reason }); onSaved() }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to save role.') }
    finally { pending.current = false; setSaving(false) }
  }
  return <Dialog title={role ? `Edit ${role.name}` : 'Create role'} onClose={() => { if (!pending.current) onClose() }} className="admin-dialog admin-dialog-wide">
    <form className="admin-dialog-body" onSubmit={event => void submit(event)}>
      <fieldset disabled={saving} className="admin-form-grid">
        <Field label="Role code"><input required readOnly={!!role} pattern="[a-z][a-z0-9_]*" maxLength={60} value={code} onChange={event => setCode(event.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))} /></Field>
        <Field label="Role name"><input required minLength={2} maxLength={80} value={name} onChange={event => setName(event.target.value)} /></Field>
        <Field label="Status"><select value={status} onChange={event => setStatus(event.target.value as AccessRole['status'])}><option value="active">Active</option><option value="inactive">Inactive</option></select></Field>
        <Field label="Purpose"><textarea maxLength={1000} value={description} onChange={event => setDescription(event.target.value)} /></Field>
      </fieldset>
      <p className="admin-callout">Changes to an active role affect its assigned staff immediately. An inactive role grants no access. Super Admin is protected.</p>
      <p><strong>Admin workspace permissions</strong></p>
      <div className="permissions-grant-list" role="group" aria-label={`${workspace} screen and action permissions`}>
        {modules.map(module => <div className="permissions-grant-row" key={module}><strong>{module.replaceAll('_', ' ')}</strong><div>{actions.map(action => <label key={action}><input type="checkbox" disabled={saving} checked={selected(module, action)} onChange={() => toggle(module, action)} /> {action.replaceAll('_', ' ')}</label>)}</div></div>)}
      </div>
      <p>{grants.length} Admin action permissions selected.</p>
      <Field label="Audit reason"><textarea required minLength={3} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></Field>
      {error && <p role="alert" className="admin-form-error">{error}</p>}
      <div className="admin-form-actions"><Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save role'}</Button></div>
    </form>
  </Dialog>
}
