import { AdminSkeleton } from '@/components/admin/Primitives'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { PageHeading, Panel, MetricCard, SearchBox, StatusBadge } from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { Button } from '@/components/ui/Button'
import { useAdminAccess } from '@/features/auth/utils/AdminAccessContext'
import { useStaffDirectory } from '@/features/staff/data/staffRepository'
import { RoleEditor } from '../components/RoleEditor'
import { canEditAdminRole, useAccessRoles, type AccessRole } from '../data/rolesRepository'
import '../permissions.css'

export function PermissionsPage() {
  const admin = useAdmin(), session = useAdminAccess(), access = useAccessRoles(), staff = useStaffDirectory()
  const [query, setQuery] = useState(''), [status, setStatus] = useState('all')
  const [editing, setEditing] = useState<{ role: AccessRole | null; initialStatus?: AccessRole['status'] } | null>(null)
  const assigned = (id: string) => staff.rows.filter(row => row.role_id === id && (admin.branchId === 'all' || row.branch_id === admin.branchId)).length
  const rows = access.roles.filter(row => (status === 'all' || row.status === status) && `${row.name} ${row.code} ${row.description}`.toLowerCase().includes(query.trim().toLowerCase()))
  const columns: Column<AccessRole>[] = [
    { key: 'role', label: 'Role', sortValue: row => row.name, render: row => <Link className="admin-record-link" to={`/permissions/${row.id}`}><strong>{row.name}</strong><small>{row.code}</small></Link> },
    { key: 'purpose', label: 'Purpose', render: row => row.description || '—' },
    { key: 'grants', label: 'Action permissions', sortValue: row => row.grants.length, render: row => row.grants.length },
    { key: 'staff', label: 'Assigned staff', sortValue: row => assigned(row.id), render: row => staff.error ? '—' : assigned(row.id) },
    { key: 'status', label: 'Status', render: row => <span className="permissions-role-status"><StatusBadge status={row.status === 'active' ? 'Active' : 'Inactive'} /></span> },
    { key: 'actions', label: 'Actions', render: row => <div className="permissions-role-actions"><Link className="admin-text-button" to={`/permissions/${row.id}`}>Details</Link>{session.superAdmin && canEditAdminRole(row) && <><button type="button" className="admin-text-button" onClick={() => setEditing({ role: row })}>Edit</button><button type="button" className="admin-text-button" onClick={() => setEditing({ role: row, initialStatus: row.status === 'active' ? 'inactive' : 'active' })}>{row.status === 'active' ? 'Deactivate' : 'Activate'}</button></>}</div> },
  ]
  return <>
    <PageHeading eyebrow="ROLES & USER PERMISSIONS" title="Roles & Permissions" description="Live role directory with Admin screen and action permissions." actions={session.superAdmin ? <Button disabled={access.loading || !!access.error} onClick={() => setEditing({ role: null })}>Create Admin role</Button> : undefined} />
    <div className="admin-metrics four-metrics"><MetricCard label="Roles" value={access.loading || access.error ? '—' : access.roles.length} note="Supabase roles" icon="shield" /><MetricCard label="Active roles" value={access.loading || access.error ? '—' : access.roles.filter(row => row.status === 'active').length} note="Active in Supabase" icon="checkCircle" tone="green" /><MetricCard label="Protected roles" value={access.loading || access.error ? '—' : access.roles.filter(row => row.is_system_protected).length} note="Cannot be edited" icon="user" tone="pink" /><MetricCard label="Assigned staff" value={staff.loading || staff.error ? '—' : staff.rows.filter(row => admin.branchId === 'all' || row.branch_id === admin.branchId).length} note="Selected branch scope" icon="users" /></div>
    <Panel title="Role directory" description={`${rows.length} matching roles`}><div className="admin-toolbar"><SearchBox value={query} onChange={setQuery} label="Search roles" /><select aria-label="Filter role status" value={status} onChange={event => setStatus(event.target.value)}><option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select><Link className="admin-text-button" to="/staff">Assign roles in Staff Management</Link></div><DataTable rows={rows} columns={columns} label="Access roles" /></Panel>
    {access.loading && <AdminSkeleton variant="table" />}
    {access.error && <p role="alert">Unable to load roles: {access.error} <button type="button" onClick={() => void access.refresh()}>Retry</button></p>}
    {staff.error && <p role="alert">Assigned staff unavailable: {staff.error}</p>}
    <p className="admin-callout">Assign Admin roles to eligible roster staff from a role’s details or use Staff Management. Existing linked accounts and CRM or Partner roles remain read only here.</p>
    {editing && <RoleEditor key={`${editing.role?.id ?? 'new'}-${editing.initialStatus ?? 'edit'}`} role={editing.role} {...(editing.initialStatus ? { initialStatus: editing.initialStatus } : {})} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void access.refresh(); admin.notify('Role saved successfully.') }} />}
  </>
}
