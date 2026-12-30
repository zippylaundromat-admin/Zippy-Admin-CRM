import { AdminSkeleton } from '@/components/admin/Primitives'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { PageHeading, Panel, DetailList, EmptyState, StatusBadge } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useStaffDirectory, type StaffRecord } from '@/features/staff/data/staffRepository'
import { useAdminAccess } from '@/features/auth/utils/AdminAccessContext'
import { RoleEditor } from '../components/RoleEditor'
import { RoleAssignmentDialog } from '../components/RoleAssignmentDialog'
import { LinkedRoleAssignmentDialog } from '../components/LinkedRoleAssignmentDialog'
import { canEditAdminRole, useAccessRoles } from '../data/rolesRepository'
import '../permissions.css'

const sections = [
  { title: 'Operations', modules: ['dashboard', 'customers', 'orders', 'tracking', 'delivery', 'collections', 'tasks'] },
  { title: 'Finance', modules: ['billing', 'payments', 'wallet', 'expenses', 'payroll', 'reports'] },
  { title: 'People & access', modules: ['staff', 'staff_accounts', 'permissions', 'kyc', 'privacy', 'service_desk'] },
  { title: 'Business settings', modules: ['branches', 'catalog', 'inventory', 'offers', 'franchise', 'settings', 'content', 'audit'] },
]
const label = (value: string) => value.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase())
export function RoleDetailPage() {
  const { id } = useParams<'id'>(), admin = useAdmin(), session = useAdminAccess(), access = useAccessRoles(), staff = useStaffDirectory()
  const [editing, setEditing] = useState(false)
  const [assigning, setAssigning] = useState(false)
  const [reassigning, setReassigning] = useState<StaffRecord | null>(null)
  const role = access.roles.find(row => row.id === id)
  if (!role) return access.loading ? <AdminSkeleton variant="detail" /> : <EmptyState as="h1" title={access.error ? 'Unable to load this role.' : 'This role is unavailable.'} action={<AdminBackButton to="/permissions">Back to roles</AdminBackButton>} />
  const assigned = staff.rows.filter(row => row.role_id === role.id && (admin.branchId === 'all' || row.branch_id === admin.branchId))
  const canAssign = session.superAdmin || ['permissions', 'staff_accounts'].every(module => session.grants.some(grant => grant.branchId === admin.branchId && grant.module === module && grant.action === 'manage_access'))
  const canAssignRoster = canAssign && (session.superAdmin || session.grants.some(grant => grant.branchId === admin.branchId && grant.module === 'staff' && grant.action === 'manage'))
  const groups = sections.map(section => ({ ...section, grants: role.grants.filter(grant => section.modules.includes(grant.module)) }))
  const other = role.grants.filter(grant => !sections.some(section => section.modules.includes(grant.module)))
  if (other.length) groups.push({ title: 'Other access', modules: [], grants: other })
  return <><AdminBackButton to="/permissions">Back to roles</AdminBackButton>
    <PageHeading eyebrow={`ACCESS ROLE · ${role.code}`} title={role.name} description={role.description || 'No purpose recorded.'} actions={<><StatusBadge status={role.status === 'active' ? 'Active' : 'Inactive'} />{session.superAdmin && canEditAdminRole(role) && <Button onClick={() => setEditing(true)}>Edit role</Button>}</>} />
    <Panel className="permissions-detail-panel" title="Role details"><DetailList items={[[ 'Code', role.code ], [ 'Status', role.status ], [ 'Access here', role.is_system_protected ? 'System protected' : canEditAdminRole(role) ? 'Editable' : 'Read only' ], [ 'Action permissions', String(role.grants.length) ], [ 'Assigned staff in scope', staff.error ? 'Unavailable' : String(assigned.length) ]]} /></Panel>
    <Panel className="permissions-detail-panel" title="Screen and action access" description="Live permissions saved in Supabase."><div className="permissions-detail-groups">{groups.map(group => <details key={group.title} className="permissions-detail-group" open={group.grants.length > 0}><summary><strong>{group.title}</strong><small>{group.grants.length} actions</small></summary><div className="permissions-detail-rows">{group.grants.length ? Array.from(new Set(group.grants.map(grant => `${grant.workspace}:${grant.module}`))).map(key => { const [workspace = '', module = ''] = key.split(':'); const grants = group.grants.filter(grant => grant.workspace === workspace && grant.module === module); return <div className="permissions-detail-row" key={key}><div><strong>{label(module)}</strong><small>{label(workspace)} workspace</small></div><div className="permissions-detail-actions">{grants.map(grant => <span key={grant.action}>{label(grant.action)}</span>)}</div></div> }) : <p>No permissions in this group.</p>}</div></details>)}</div></Panel>
    <Panel className="permissions-assigned-staff-panel" title="Assigned staff" description="Only staff visible in the selected branch scope."><div className="permissions-staff-grid">{assigned.map(person => <div className="permissions-staff-card" key={person.id}><div className="permissions-staff-avatar" aria-hidden="true">{person.name.slice(0, 1).toUpperCase()}</div><div className="permissions-staff-info"><strong>{person.name}</strong><small>{person.email || person.phone || 'Roster staff'}</small><StatusBadge status={person.status} /></div><div className="permissions-staff-actions"><Link className="admin-text-button" to={`/staff/${person.id}`}>View</Link>{canAssign && canEditAdminRole(role) && person.profile_id && person.status.toLowerCase() === 'active' && <button type="button" className="admin-text-button" onClick={() => setReassigning(person)}>Change role</button>}</div></div>)}{!assigned.length && (staff.loading ? <AdminSkeleton variant="cards" rows={2} /> : <p>No assigned staff in this branch scope.</p>)}</div><div className="admin-row-actions">{role.status === 'active' && canAssignRoster && canEditAdminRole(role) && <Button disabled={staff.loading || !!staff.error} onClick={() => setAssigning(true)}>Assign to roster staff</Button>}<Link className="admin-text-button" to="/staff">Manage staff assignments</Link></div>{staff.error && <p role="alert">{staff.error}</p>}</Panel>
    {editing && <RoleEditor role={role} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); void access.refresh(); admin.notify('Role saved successfully.') }} />}
    {assigning && <RoleAssignmentDialog role={role} staff={staff.rows.filter(person => admin.branchId === 'all' || person.branch_id === admin.branchId)} onClose={() => setAssigning(false)} onSaved={() => { setAssigning(false); void staff.reload(); admin.notify('Role assigned successfully.') }} />}
    {reassigning && <LinkedRoleAssignmentDialog person={reassigning} roles={access.roles} onClose={() => setReassigning(null)} onSaved={() => { setReassigning(null); void staff.reload(); admin.notify('Staff role changed successfully.') }} />}
  </>
}
