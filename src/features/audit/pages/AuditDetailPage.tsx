import { AdminSkeleton } from '@/components/admin/Primitives'
import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { PageHeading, Panel, DetailList, EmptyState } from '@/components/admin/Primitives'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { registerAdminRefresh } from '@/features/admin/context/adminRefreshRegistry'
import { readAuditEvent, type AuditEvent } from '../data/auditRepository'

const dateFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short',
})
const readable = (value: string) => value.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase())

function snapshotText(snapshot: Record<string, unknown> | null) {
  return snapshot && Object.keys(snapshot).length ? JSON.stringify(snapshot, null, 2) : 'No safe fields were recorded.'
}

export function AuditDetailPage() {
  const { id = '' } = useParams<'id'>()
  const admin = useAdmin()
  const [row, setRow] = useState<AuditEvent | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!id) { setRow(null); setLoading(false); return true }
    setLoading(true)
    setError('')
    try {
      const event = await readAuditEvent(id, admin.branchId)
      setRow(event)
      return true
    } catch (problem) {
      setRow(null)
      setError(problem instanceof Error ? problem.message : 'Audit record could not be loaded.')
      return false
    } finally {
      setLoading(false)
    }
  }, [admin.branchId, id])

  useEffect(() => {
    void load()
    return registerAdminRefresh(load)
  }, [load])

  if (loading) return <><AdminBackButton to="/audit-logs">Back to audit logs</AdminBackButton><AdminSkeleton variant="detail" /></>
  if (error) return <><AdminBackButton to="/audit-logs">Back to audit logs</AdminBackButton><EmptyState as="h1" title="This activity record could not be loaded." description={error} action={<button type="button" className="admin-text-button" onClick={() => void load()}>Retry</button>} /></>
  if (!row) return <EmptyState as="h1" title="This activity record isn’t available in your scope." action={<AdminBackButton to="/audit-logs">Back to audit logs</AdminBackButton>} />

  const changedFields = row.changed_fields.length ? row.changed_fields.map(readable).join(', ') : 'No field names were recorded.'
  return <>
    <AdminBackButton to="/audit-logs">Back to audit logs</AdminBackButton>
    <PageHeading eyebrow={`${readable(row.module)} · ${row.id}`} title={readable(row.action)} description="Read-only change record from the append-only Supabase audit log. Personal and sensitive fields are omitted from snapshots." />
    <Panel title="Activity details">
      <DetailList items={[
        ['Actor', row.actor_name],
        ['Branch', row.branch_name],
        ['Module', readable(row.module)],
        ['Action', readable(row.action)],
        ['Time', `${dateFormatter.format(new Date(row.occurred_at))} IST`],
        ['Record type', readable(row.entity_type)],
        ['Record ID', row.entity_id ?? '—'],
        ['Changed fields', changedFields],
      ]} />
    </Panel>
    <div className="admin-two-column">
      <Panel title="Before"><pre className="m3-json">{snapshotText(row.before_snapshot)}</pre></Panel>
      <Panel title="After"><pre className="m3-json">{snapshotText(row.after_snapshot)}</pre></Panel>
    </div>
  </>
}
