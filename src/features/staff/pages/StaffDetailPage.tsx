import { useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { AdminSkeleton, DetailList, EmptyState, PageHeading, Panel, StatusBadge } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { EntityDetail } from '@/features/management/components/EntityDetail'
import { useManagement } from '@/features/management/context/ManagementContext'
import { staffDefinition } from '../data/definition'
import { StaffOperations } from '../components/StaffOperations'
import { StaffInvitationDialog } from '../components/StaffInvitationDialog'
import { useStaffDirectory } from '../data/staffRepository'

export function StaffDetailPage() {
  const { id } = useParams<'id'>()
  const [params] = useSearchParams()
  const fromRiders = params.get('from') === 'riders'
  const backPath = fromRiders ? '/staff/riders' : '/staff/all'
  const backLabel = fromRiders ? 'Back to Riders' : 'Back to All Staff'
  const admin = useAdmin()
  const management = useManagement()
  const directory = useStaffDirectory()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<(typeof directory.rows)[number] | null>(null)
  // Existing attendance entries still link to their original local workforce records.
  if (management.state.records.staff.some(row => row.id === id)) {
    return <EntityDetail definition={staffDefinition} tools={row => <StaffOperations staffId={row.id} />} />
  }

  const row = directory.rows.find(person => person.id === id)
  if (!row && directory.loading) return <Panel title="Staff details"><AdminSkeleton variant="detail" rows={5} /></Panel>
  if (!row) return <EmptyState as="h1"
    title={directory.error || 'This record isn’t here.'}
    action={<AdminBackButton to={backPath}>{backLabel}</AdminBackButton>}
  />
  const branch = row.branch_id ? admin.state.branches.find(item => item.id === row.branch_id)?.name ?? '—' : 'All branches'
  const essentials: [string, string][] = [
    ['Name', row.name], ['Mobile Number', row.phone || '—'], ['Branch', branch],
  ]
  if (row.role_code !== 'rider') essentials.push(['Work email', row.email || '—'], ['Role', row.role])

  return <>
    <AdminBackButton to={backPath}>{backLabel}</AdminBackButton>
    <PageHeading eyebrow={`STAFF MEMBER · ${row.id}`} title={row.name} description="A clear record, with every detail in one place."
      actions={<><StatusBadge status={row.status} />{row.can_manage && <Button onClick={() => { setDraft(row); setEditing(true) }}>Edit staff member</Button>}</>}
    />
    <Panel title="Record essentials"><DetailList items={essentials} /></Panel>
    {!row.registry && <StaffOperations staffId={row.id} />}
    {editing && draft && <StaffInvitationDialog draft={draft} roles={directory.roles} ridersOnly={draft.role_code === 'rider'} onSaved={directory.reload} onClose={() => setEditing(false)} />}
  </>
}
