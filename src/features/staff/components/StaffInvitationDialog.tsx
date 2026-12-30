import { useRef, useState, type FormEvent } from 'react'
import { Dialog } from '@/components/admin/AdminDialog'
import { AdminSkeleton, Field } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { provisionAdminStaffAccount, saveStaffRecord, type StaffRecord, type StaffRole } from '../data/staffRepository'
import { useAccessRoles, canEditAdminRole } from '@/features/permissions/data/rolesRepository'
import { AccountPasswordField } from '@/features/staff-accounts/components/AccountPasswordField'
import { useAdminAccess } from '@/features/auth/utils/AdminAccessContext'

export function StaffInvitationDialog({ draft, roles, ridersOnly = false, staffOnly = false, rolesLoading, rolesError, onRetry, onClose, onSaved }: {
  draft: StaffRecord | null
  roles: StaffRole[]
  ridersOnly?: boolean
  staffOnly?: boolean
  rolesLoading?: boolean
  rolesError?: string
  onRetry?: () => void
  onClose: () => void
  onSaved: () => void
}) {
  const admin = useAdmin()
  const session = useAdminAccess()
  const access = useAccessRoles()
  const [roleId, setRoleId] = useState(draft?.role_id ?? '')
  const [name, setName] = useState(draft?.name ?? '')
  const [mobile, setMobile] = useState(draft?.phone ?? '')
  const [email, setEmail] = useState(draft?.email ?? '')
  const [pin, setPin] = useState('')
  const [password, setPassword] = useState('')
  const [reason, setReason] = useState('')
  const [resetPin, setResetPin] = useState(false)
  const [branchId, setBranchId] = useState(draft?.branch_id ?? (admin.branchId === 'all' ? '' : admin.branchId))
  const [preview, setPreview] = useState<{ name: string; phone: string; role: string; branch: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const submitting = useRef(false)
  const creatingAdminAccount = staffOnly && draft === null
  const riderForm = ridersOnly || (!staffOnly && draft === null) || draft?.role_code === 'rider'
  const linked = draft !== null && !draft.registry
  const customRoles = access.roles.filter(option => option.status === 'active' && canEditAdminRole(option)
    && ['staff_accounts', 'permissions'].every(module => session.superAdmin || session.grants.some(grant => grant.branchId === branchId && grant.module === module && grant.action === 'manage_access'))
    && option.grants.every(grant => session.superAdmin || session.grants.some(actor => actor.branchId === branchId && actor.module === grant.module && (actor.action === grant.action || (grant.action === 'view' && actor.action === 'manage')))))
  const role = linked ? { id: draft.role_id, code: draft.role_code, name: draft.role }
    : creatingAdminAccount ? customRoles.find(option => option.id === roleId)
      : roles.find(option => riderForm ? option.code === 'rider' : option.id === roleId)
  const credentialsEditable = !linked && role?.code === 'rider'
  const showPin = credentialsEditable && (!draft || resetPin)
  const branches = admin.state.branches.filter(branch => branch.status === 'Active' && (
    admin.branchId === 'all' || branch.id === admin.branchId
  ))

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (submitting.current || !role) return
    const branch = branches.find(option => option.id === branchId)
    if (!linked && !branch) {
      setError('Choose an active branch.')
      return
    }
    submitting.current = true
    setSaving(true)
    setError('')
    try {
      if (creatingAdminAccount && role) {
        await provisionAdminStaffAccount({ name, mobile, email, branchId, roleId: role.id, password, reason })
        setPassword('')
        onSaved()
        admin.notify('Admin staff account created and assigned successfully.')
        onClose()
        return
      }
      const phone = await saveStaffRecord({ name, mobile, email, branchId, role, draft, pin: showPin ? pin : '' })
      setPin('')
      onSaved()
      if (phone && branch && (!draft || draft.draft)) {
        setPreview({ name: name.trim(), phone, role: role.name, branch: branch.name })
      } else {
        onClose()
      }
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Unable to save the staff record.')
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }

  if (preview) return (
    <Dialog title="Invitation preview" onClose={onClose} className="admin-dialog admin-dialog-wide">
      <div className="admin-dialog-body">
        <p><strong>To:</strong> {preview.phone}</p>
        <p className="admin-callout">Hi {preview.name}, Zippy Laundromat &amp; DC invites you to join the {preview.branch} branch as {preview.role}.</p>
        <div className="admin-form-actions">
          <Button variant="secondary" onClick={onClose}>Close</Button>
          <Button disabled>Send SMS</Button>
        </div>
      </div>
    </Dialog>
  )

  return (
    <Dialog title={draft ? (riderForm ? 'Edit rider' : 'Edit staff member') : creatingAdminAccount ? 'Add Admin staff account' : 'Add rider'} onClose={() => { if (!submitting.current) onClose() }} className="admin-dialog admin-dialog-wide">
      <form className="admin-dialog-body" onSubmit={event => void submit(event)}>
        <fieldset className="admin-form-grid" disabled={saving}>
          {creatingAdminAccount && <Field label="Branch"><select required disabled={admin.branchesLoading} value={branchId} onChange={event => { setBranchId(event.target.value); setRoleId(''); setError('') }}>
            <option value="">Choose a branch</option>
            {branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
          </select></Field>}
          {!role && riderForm && !rolesError && (rolesLoading ? <AdminSkeleton variant="list" rows={1} /> : <p role="status">The Rider role is unavailable.</p>)}
          {!role && creatingAdminAccount && !rolesError && (admin.branchesLoading || access.loading ? <AdminSkeleton variant="list" rows={1} /> : <p role="status">{!branchId ? 'Choose a branch to see roles you can assign.' : customRoles.length ? 'Choose an active Admin role.' : 'No assignable Admin-only roles are available for this branch.'}</p>)}
          {!role && creatingAdminAccount && customRoles.length > 0 && <Field label="Admin role">
            <select required disabled={saving || access.loading} value={roleId} onChange={event => { setRoleId(event.target.value); setError('') }}>
              <option value="">Choose an Admin role</option>
              {customRoles.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
            </select>
          </Field>}
          {!role && !riderForm && <Field label="Role">
            <select required disabled={rolesLoading || !roles.length} value={roleId} onChange={event => { setRoleId(event.target.value); setError('') }}>
              <option value="">{rolesLoading ? 'Loading staff roles…' : roles.length ? 'Choose a role' : 'No staff roles available'}</option>
              {roles.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
            </select>
          </Field>}
          {role && <>
            {creatingAdminAccount && <Field label="Admin role"><select required disabled={saving || access.loading} value={roleId} onChange={event => { setRoleId(event.target.value); setError('') }}>{customRoles.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}</select></Field>}
            <Field label="Name"><input required autoComplete="name" minLength={2} maxLength={160} value={name} onChange={event => setName(event.target.value)} /></Field>
            {linked ? <>
              <Field label="Mobile Number"><input readOnly value={mobile || '—'} /></Field>
              <Field label="Branch"><input readOnly value={admin.state.branches.find(item => item.id === branchId)?.name ?? '—'} /></Field>
            </> : <><Field label="Mobile Number"><input required type="tel" autoComplete="tel" maxLength={24} value={mobile} onChange={event => setMobile(event.target.value)} /></Field>
            {!creatingAdminAccount && <Field label="Branch"><select required disabled={draft?.pin_enabled} value={branchId} onChange={event => setBranchId(event.target.value)}>
              <option value="">Choose a branch</option>
              {branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </select></Field>}
            {role.code !== 'rider' && <Field label="Work email"><input required type="email" autoComplete="email" maxLength={254} value={email} onChange={event => setEmail(event.target.value)} /></Field>}
            </>}
            {showPin && <Field label={draft ? 'New four-digit PIN' : 'Four-digit PIN'}>
              <input required type="password" inputMode="numeric" autoComplete="new-password" pattern="[0-9]{4}"
                minLength={4} maxLength={4} value={pin} onChange={event => setPin(event.target.value.replace(/[^0-9]/g, '').slice(0, 4))} />
            </Field>}
            {creatingAdminAccount && <><AccountPasswordField value={password} onChange={setPassword} /><Field label="Audit reason"><textarea required minLength={3} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></Field></>}
          </>}
        </fieldset>
        {rolesError && <p className="admin-form-error" role="alert">{rolesError}</p>}
        {error && <p className="admin-form-error" role="alert">{error}</p>}
        <div className="admin-form-actions">
          <Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
          {rolesError && onRetry && <Button variant="secondary" onClick={onRetry}>Retry</Button>}
          {draft && credentialsEditable && <Button variant="secondary" disabled={saving} onClick={() => { setResetPin(!resetPin); setPin('') }}>
            {resetPin ? 'Keep current PIN' : draft.pin_enabled ? 'Reset PIN' : 'Set PIN'}
          </Button>}
          {role && !linked && !riderForm && <Button variant="ghost" disabled={saving} onClick={() => { setRoleId(''); setError('') }}>Change role</Button>}
          {role && <Button type="submit" disabled={saving || (!linked && admin.branchesLoading) || (creatingAdminAccount && access.loading)}>{saving ? 'Saving…' : creatingAdminAccount ? 'Create staff account' : !draft || draft.draft ? 'Save & preview invitation' : 'Save staff record'}</Button>}
        </div>
      </form>
    </Dialog>
  )
}
