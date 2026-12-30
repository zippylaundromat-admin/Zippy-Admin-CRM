import { useRef, useState, type FormEvent } from 'react'
import { Dialog } from '@/components/admin/AdminDialog'
import { Field } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { getSupabaseClient } from '@/lib/supabase/client'
import type { StaffRecord } from '@/features/staff/data/staffRepository'
import { canEditAdminRole, type AccessRole } from '../data/rolesRepository'
import { useAdminAccess } from '@/features/auth/utils/AdminAccessContext'

export function LinkedRoleAssignmentDialog({ person, roles, onClose, onSaved }: {
  person: StaffRecord; roles: AccessRole[]; onClose: () => void; onSaved: () => void
}) {
  const session = useAdminAccess()
  const [roleId, setRoleId] = useState(person.role_id)
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const allowed = (module: string) => session.superAdmin || session.grants.some(grant => grant.branchId === person.branch_id && grant.module === module && grant.action === 'manage_access')
  const canDelegate = (role: AccessRole) => role.grants.every(grant => session.superAdmin
    || session.grants.some(actor => actor.branchId === person.branch_id && actor.module === grant.module
      && (actor.action === grant.action || (grant.action === 'view' && actor.action === 'manage'))))
  const available = roles.filter(role => role.status === 'active' && canEditAdminRole(role)
    && allowed('staff_accounts') && allowed('permissions') && canDelegate(role))
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (pending.current) return
    if (!available.some(role => role.id === roleId) || roleId === person.role_id || reason.trim().length < 3) {
      setError('Choose a different active Admin role and enter an audit reason.'); return
    }
    pending.current = true; setSaving(true); setError('')
    try {
      const { error: problem } = await getSupabaseClient().rpc('admin_reassign_staff_role', {
        p_assignment_id: person.id, p_role_id: roleId,
        p_expected_updated_at: person.updated_at, p_reason: reason.trim(),
      })
      if (problem) throw problem
      onSaved()
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to change this role.') }
    finally { pending.current = false; setSaving(false) }
  }
  return <Dialog title={`Change ${person.name}'s role`} onClose={() => { if (!pending.current) onClose() }} className="admin-dialog">
    <form className="admin-dialog-body" onSubmit={event => void submit(event)}>
      <p>This changes the linked Admin assignment in {person.branch_id ? 'the assigned branch' : 'its current scope'}. Existing sign-in identity and other assignments stay intact.</p>
      <Field label="Admin role"><select required disabled={saving} value={roleId} onChange={event => setRoleId(event.target.value)}>
        {available.map(role => <option key={role.id} value={role.id}>{role.name}</option>)}
      </select></Field>
      <Field label="Audit reason"><textarea required minLength={3} maxLength={1000} disabled={saving} value={reason} onChange={event => setReason(event.target.value)} /></Field>
      {error && <p role="alert" className="admin-form-error">{error}</p>}
      <div className="admin-form-actions"><Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving || roleId === person.role_id}>{saving ? 'Saving…' : 'Change role'}</Button></div>
    </form>
  </Dialog>
}
