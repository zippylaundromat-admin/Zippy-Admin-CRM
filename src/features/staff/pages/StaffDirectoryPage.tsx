import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { AdminSkeleton, PageHeading, Panel, SearchBox, StatusBadge } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { exportCsv } from '@/utils/exportCsv'
import { money } from '@/utils/date'
import { StaffInvitationDialog } from '../components/StaffInvitationDialog'
import { StaffRecordActionDialog } from '../components/StaffRecordActionDialog'
import { RiderCrmOrderAccessDialog } from '../components/RiderCrmOrderAccessDialog'
import { useStaffDirectory, type StaffRecord, type StaffRecordAction } from '../data/staffRepository'
import './staff-hub.css'
import { useAdminAccess } from '@/features/auth/utils/AdminAccessContext'

export function StaffDirectoryPage({ ridersOnly = false }: { ridersOnly?: boolean }) {
  const admin = useAdmin()
  const session = useAdminAccess()
  const directory = useStaffDirectory()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('All')
  const [roleId, setRoleId] = useState('')
  const [editing, setEditing] = useState<StaffRecord | null | undefined>(undefined)
  const [pendingAction, setPendingAction] = useState<{ record: StaffRecord; action: StaffRecordAction } | null>(null)
  const [orderAccessRecord, setOrderAccessRecord] = useState<StaffRecord | null>(null)
  const scoped = directory.rows.filter(row => (
    (!ridersOnly || row.role_code === 'rider')
    && (admin.branchId === 'all' || !row.branch_id || row.branch_id === admin.branchId)
  ))
  const canAddAdminStaff = session.superAdmin || session.grants.some(grant => grant.branchId === admin.branchId && grant.module === 'staff' && grant.action === 'manage')
  const statuses = [...new Set(scoped.map(row => row.status))]
  const roles = [...new Map(scoped.map(row => [row.role_id, row.role])).entries()]
    .sort((first, second) => first[1].localeCompare(second[1]))
  const branchName = (row: StaffRecord) => row.branch_id
    ? admin.state.branches.find(branch => branch.id === row.branch_id)?.name ?? '—'
    : 'All branches'
  const search = query.trim().toLowerCase()
  const rows = scoped.filter(row => (
    [row.name, row.phone, row.email, row.role, branchName(row)].join(' ').toLowerCase().includes(search)
    && (status === 'All' || row.status === status)
    && (ridersOnly || !roleId || row.role_id === roleId)
  ))
  const emptyMessage = scoped.length
    ? 'No records match your filters.'
    : ridersOnly ? 'No riders in this branch selection.' : 'No staff in this branch selection.'
  const recordPath = (id: string) => `/staff/${id}${ridersOnly ? '?from=riders' : ''}`
  const columns: Column<StaffRecord>[] = [
    { key: 'name', label: ridersOnly ? 'Rider' : 'Staff member', sortValue: row => row.name, render: row => (
      <Link className="admin-record-link" to={recordPath(row.id)}>
        <strong>{row.name}</strong><small>{row.phone || row.email || '—'}</small>
      </Link>
    ) },
    { key: 'branch', label: 'Branch', render: branchName },
    { key: 'role', label: 'Role', render: row => row.role },
    { key: 'salary', label: 'Monthly salary', sortValue: row => row.salary ?? 0, render: row => row.salary === null ? '—' : money(row.salary) },
    { key: 'status', label: 'Status', render: row => <StatusBadge status={row.status} /> },
    { key: 'actions', label: 'Actions', render: row => (
      <div className="staff-row-actions">
        <Link className="staff-table-action" to={recordPath(row.id)}>Details</Link>
        {row.can_manage && <>
          <button type="button" className="staff-table-action" onClick={() => setEditing(row)}><Icon name="edit" size={14} /> Edit</button>
          <button type="button" className="staff-table-action" data-tone={row.status === 'Active' ? 'warning' : 'positive'} onClick={() => setPendingAction({
            record: row, action: row.status === 'Active' ? 'deactivate' : 'activate',
          })}>{row.status === 'Active' ? 'Deactivate' : 'Activate'}</button>
          {ridersOnly && row.role_code === 'rider' && (row.profile_id || row.pin_enabled) && !row.draft &&
            <button type="button" className="staff-table-action staff-order-access-action" onClick={() => setOrderAccessRecord(row)}>CRM Order Access</button>}
        </>}
        {row.can_delete && <button type="button" className="staff-table-action" data-tone="danger"
          onClick={() => setPendingAction({ record: row, action: 'delete' })}>Delete</button>}
      </div>
    ) },
  ]

  return <div className={`staff-workspace staff-list-page${ridersOnly ? ' staff-rider-directory' : ''}`}>
    <AdminBackButton to="/staff">Back to Staff Management</AdminBackButton>
    <PageHeading eyebrow="STAFF MANAGEMENT" title={ridersOnly ? 'Riders' : 'All Staff'}
      description={ridersOnly ? 'Manage riders and invitation drafts by branch.' : 'Browse CRM members, riders and other staff by branch.'} actions={<>
      <Button variant="secondary" onClick={() => exportCsv('zippy-staff.csv',
        ['ID', 'Name', 'Work email', 'Mobile Number', 'Branch', 'Role', 'Monthly base salary (INR)', 'Joined on', 'Status'],
        rows.map(row => [row.id, row.name, row.email ?? '', row.phone ?? '', branchName(row), row.role, row.salary ?? '', row.joined_on ?? '', row.status]))}>
        <Icon name="download" size={17} /> Export matching records
      </Button>
      {(ridersOnly || canAddAdminStaff) && <Button className="staff-primary-action" onClick={() => setEditing(null)}>
        <Icon name="plus" size={18} /> {ridersOnly ? 'Add rider' : 'Add Admin staff'}
      </Button>}
    </>} />
    <Panel title={ridersOnly ? 'Rider directory' : 'Staff directory'}
      description={!directory.error && !directory.loading ? `${rows.length} matching records` : ''}>
      <div className="admin-toolbar">
        <SearchBox value={query} onChange={setQuery} label={ridersOnly ? 'Search riders' : 'Search staff'} />
        <select aria-label="Filter staff status" value={status} onChange={event => setStatus(event.target.value)}>
          <option value="All">All statuses</option>
          {statuses.map(value => <option key={value}>{value}</option>)}
        </select>
        {!ridersOnly && <select aria-label="Filter staff role" value={roleId} onChange={event => setRoleId(event.target.value)}>
          <option value="">All roles</option>
          {roles.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>}
        <button type="button" className="staff-table-action" onClick={() => {
          setQuery('')
          setStatus('All')
          setRoleId('')
        }}>Reset filters</button>
        {directory.error && <button type="button" className="staff-table-action" onClick={directory.reload}>
          <Icon name="refresh" size={15} /> Retry
        </button>}
      </div>
      {directory.error ? <p className="staff-directory-message" role="alert">{directory.error}</p>
        : directory.loading ? <AdminSkeleton variant="table" rows={5} />
          : rows.length ? <DataTable rows={rows}
            columns={ridersOnly ? columns.filter(column => !['role', 'salary'].includes(column.key)) : columns}
            label={ridersOnly ? 'Rider records' : 'Staff records'} />
            : <p className="staff-directory-message" role="status">{emptyMessage}</p>}
    </Panel>
    {(editing || editing === null) && <StaffInvitationDialog draft={editing} roles={directory.roles} rolesLoading={directory.loading}
      ridersOnly={ridersOnly} staffOnly={!ridersOnly} rolesError={directory.error} onRetry={directory.reload} onSaved={directory.reload} onClose={() => setEditing(undefined)} />}
    {pendingAction && <StaffRecordActionDialog record={pendingAction.record} action={pendingAction.action}
      onClose={() => setPendingAction(null)} onSaved={directory.reload} />}
    {orderAccessRecord && <RiderCrmOrderAccessDialog record={orderAccessRecord} branch={branchName(orderAccessRecord)}
      onClose={() => setOrderAccessRecord(null)} onSaved={directory.reload} />}
  </div>
}

export function RidersPage() {
  return <StaffDirectoryPage ridersOnly />
}
