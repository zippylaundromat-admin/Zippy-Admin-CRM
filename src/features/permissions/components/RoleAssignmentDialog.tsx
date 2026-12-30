import { useRef, useState, type FormEvent } from 'react'
import { Dialog } from '@/components/admin/AdminDialog'
import { Field } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { getSupabaseClient } from '@/lib/supabase/client'
import { readAdminSession } from '@/features/auth/utils/adminAuth'
import type { StaffRecord } from '@/features/staff/data/staffRepository'
import { canEditAdminRole, type AccessRole } from '../data/rolesRepository'

export function RoleAssignmentDialog({ role, staff, onClose, onSaved }: { role: AccessRole; staff: StaffRecord[]; onClose: () => void; onSaved: () => void }) {
  const [staffId, setStaffId] = useState(''), [saving, setSaving] = useState(false), [error, setError] = useState('')
  const pending = useRef(false)
  const available = staff.filter(row => row.registry && !row.profile_id && row.role_code !== 'rider' && row.can_manage && row.branch_id && row.email && row.phone && row.role_id !== role.id)
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (pending.current) return
    const person = available.find(row => row.id === staffId)
    if (!person || role.status !== 'active' || !canEditAdminRole(role)) { setError('Choose an eligible roster record and active Admin role.'); return }
    pending.current = true; setSaving(true); setError('')
    try {
      const client = getSupabaseClient()
      const session = await readAdminSession()
      if (!session) throw new Error('Active Admin access is required to assign this role.')
      const { error: problem } = await client.rpc('manage_admin_staff', { p_request: {
        action: 'edit', id: person.id, updated_at: person.updated_at, name: person.name,
        phone: person.phone, branch_id: person.branch_id, email: person.email, role_id: role.id,
      } })
      if (problem) throw problem
      onSaved()
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to assign this role.') }
    finally { pending.current = false; setSaving(false) }
  }
  return <Dialog title={`Assign ${role.name}`} onClose={() => { if (!pending.current) onClose() }} className="admin-dialog">
    <form className="admin-dialog-body" onSubmit={event => void submit(event)}>
      <p>Assign this active role to an existing unlinked roster record. This does not create sign-in access. Linked staff accounts and rider credentials use their protected access workflows.</p>
      <Field label="Roster staff"><select required disabled={saving || !available.length} value={staffId} onChange={event => setStaffId(event.target.value)}><option value="">Choose staff</option>{available.map(row => <option key={row.id} value={row.id}>{row.name} · {row.role}</option>)}</select></Field>
      {!available.length && <p role="status">No eligible roster records in this branch scope.</p>}
      {error && <p role="alert" className="admin-form-error">{error}</p>}
      <div className="admin-form-actions"><Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving || !available.length}>{saving ? 'Assigning…' : 'Assign role'}</Button></div>
    </form>
  </Dialog>
}
