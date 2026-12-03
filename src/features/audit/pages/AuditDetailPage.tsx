import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { useParams } from 'react-router-dom'
import { useManagement } from '@/features/management/context/ManagementContext'
import { PageHeading, Panel, DetailList, EmptyState } from '@/components/admin/Primitives'
export function AuditDetailPage() {
  const { id } = useParams<'id'>(), management = useManagement(), row = management.state.audit.find((entry) => entry.id === id)
  if (!row) return <EmptyState as="h1" title="This activity record isn’t here." action={<AdminBackButton to="/audit-logs">Back to audit logs</AdminBackButton>} />
  return <><AdminBackButton to="/audit-logs">Back to audit logs</AdminBackButton><PageHeading eyebrow={`${row.module.toUpperCase()} · ${row.id}`} title={row.action} description="A read-only snapshot of this local change, limited to 12 changed records per collection." /><Panel title="Activity details"><DetailList items={[[ 'Actor', row.actor ], ['Time', row.at], ['Record', row.entityId], ['Branch', row.branchId]]} /></Panel><div className="admin-two-column"><Panel title="Before"><pre className="m3-json">{row.before || 'No previous value.'}</pre></Panel><Panel title="After"><pre className="m3-json">{row.after || 'No new value.'}</pre></Panel></div></>
}
