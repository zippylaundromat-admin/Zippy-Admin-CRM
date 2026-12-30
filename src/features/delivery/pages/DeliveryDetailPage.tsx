import { AdminSkeleton } from '@/components/admin/Primitives'
import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import {
  PageHeading,
  Panel,
  DetailList,
  StatusBadge,
  EmptyState,
} from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/admin/AdminDialog'
import { AdminOrderPaymentDialog } from '@/features/orders/components/AdminOrderPaymentDialog'
import { getSupabaseClient } from '@/lib/supabase/client'
import { AssignmentDialog } from '../components/AssignmentDialog'
import { DeliveryActionDialog } from '../components/DeliveryActionDialog'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { money, displayDate } from '@/utils/date'
import './delivery-evidence.css'
export function DeliveryDetailPage() {
  const { id } = useParams<'id'>(),
    admin = useAdmin(),
    task = admin.state.deliveries.find((row) => row.id === id),
    [assign, setAssign] = useState(false),
    [pay, setPay] = useState(false),
    [evidence, setEvidence] = useState<{ id: string; name: string; storagePath: string }[]>([]),
    [evidenceLoading, setEvidenceLoading] = useState(true),
    [evidenceError, setEvidenceError] = useState(''),
    [preview, setPreview] = useState<{ name: string; url: string } | null>(null),
    [previewLoading, setPreviewLoading] = useState<string | null>(null),
    [action, setAction] = useState<
      'start' | 'complete' | 'fail' | 'cancel' | null
    >(null)
  useEffect(() => {
    if (!task?.backendId) return
    let active = true
    setEvidenceLoading(true)
    setEvidence([])
    setEvidenceError('')
    const client = getSupabaseClient()
    void client.from('order_attachments').select('id,original_filename,storage_path,status').eq('fulfillment_id', task.backendId).neq('status', 'deleted').then(async ({ data, error }) => {
      if (error) { if (active) { setEvidenceError('Delivery evidence is unavailable under the current access policy.'); setEvidenceLoading(false) } return }
      if (active) { setEvidence((data ?? []).map(row => ({ id: row.id, name: row.original_filename, storagePath: row.storage_path }))); setEvidenceError(''); setEvidenceLoading(false) }
    })
    return () => { active = false }
  }, [task?.backendId])
  async function openEvidence(file: { id: string; name: string; storagePath: string }) {
    setPreviewLoading(file.id)
    setEvidenceError('')
    try {
      const { data, error } = await getSupabaseClient().storage.from('order-evidence').createSignedUrl(file.storagePath, 60)
      if (error || !data?.signedUrl) throw error ?? new Error('Preview unavailable.')
      setPreview({ name: file.name, url: data.signedUrl })
    } catch { setEvidenceError('The secured evidence preview could not be opened. Refresh and try again.') }
    finally { setPreviewLoading(null) }
  }
  if (!task)
    return (
      <EmptyState
        as="h1"
        title="This delivery task isn’t here."
        action={<AdminBackButton to="/delivery">Back to delivery operations</AdminBackButton>}
      />
    )
  const order = admin.state.orders.find((row) => row.id === task.orderId)!,
    agent = admin.state.agents.find((row) => row.id === task.agentId),
    active = ['Scheduled', 'On route'].includes(task.status)
  return (
    <>
      <AdminBackButton to="/delivery">
        Back to delivery operations
      </AdminBackButton>
      <PageHeading
        eyebrow={`${task.kind.toUpperCase()} · ${order.snapshot.branch}`}
        title={task.id}
        description={`${order.snapshot.customer} · ${displayDate(task.date)} · ${task.window}`}
        actions={
          <>
            <StatusBadge status={task.status} />
            {task.status === 'Scheduled' && (
              <Button variant="secondary" onClick={() => setAssign(true)}>
                Reassign
              </Button>
            )}
            {active && (task.status === 'Scheduled' || task.handover) && (
              <Button
                onClick={() => setAction(task.status === 'Scheduled' ? 'start' : 'complete')}
              >
                {task.status === 'Scheduled'
                  ? 'Start route'
                  : task.kind === 'Pickup' ? 'Confirm branch receipt' : 'Complete delivery'}
              </Button>
            )}
          </>
        }
      />
      <div className="admin-two-column">
        <Panel title="The route, clearly in view">
          <DetailList
            items={[
              [
                'Order',
                <Link key="order" to={`/orders/${order.id}`}>
                  {order.id}
                </Link>,
              ],
              ['Customer', order.snapshot.customer],
              ['Phone', order.snapshot.phone],
              ['Address', order.snapshot.address],
              ['Rider', agent ? `${agent.name} · ${agent.phone}` : 'Unassigned'],
              ['Branch', order.snapshot.branch],
              ['Schedule', `${displayDate(task.date)} · ${task.window}`],
              ['Rider notes', task.notes || 'No additional notes'],
              ['Balance to collect', money(orderDue(order))],
              ['Customer handover', task.handover ? `Verified · ${displayDate(task.handover.verifiedAt)} · ${task.handover.actor}` : task.status === 'Completed' ? 'Historical record · verification evidence unavailable' : 'Awaiting protected handover workflow'],
              ...(task.handover && task.kind === 'Pickup' ? [['Pickup evidence', `${task.handover.garments} garments · ${task.handover.bags} bags · Photo reference: ${task.handover.photo}`] as [string, string], ['Branch receipt', task.branchReceivedAt ? displayDate(task.branchReceivedAt) : 'Awaiting branch handover'] as [string, string]] : []),
            ]}
          />
          <div className="ops-inline-actions">
            {orderDue(order) > 0 && (
              <Button onClick={() => setPay(true)}>Record collection</Button>
            )}
            {active && !task.handover && (
              <>
                <Button variant="secondary" onClick={() => setAction('fail')}>
                  Failed attempt
                </Button>
                <Button variant="ghost" onClick={() => setAction('cancel')}>
                  Cancel task
                </Button>
              </>
            )}
          </div>
          {task.status === 'On route' && !task.handover && <p className="admin-callout">Customer handover and camera evidence must be verified in the Rider App before this task can be completed.</p>}
        </Panel>
        <Panel
          title="Assignment history"
          description="Status updates stay connected to the order."
        >
          <ol className="ops-timeline">
            {[...task.history].reverse().map((event) => (
              <li key={event.id}>
                <span />
                <div>
                  <strong>{event.title}</strong>
                  <p>{event.detail}</p>
                  <small>
                    {displayDate(event.at)} · {event.actor}
                  </small>
                </div>
              </li>
            ))}
          </ol>
        </Panel>
        <Panel title="Delivery evidence" description="Files attached to this assignment under the existing order evidence policy.">
          {evidenceError && <p role="alert" className="admin-form-error">{evidenceError}</p>}
          {evidenceLoading ? <AdminSkeleton variant="detail" /> : evidence.length ? <ul className="delivery-evidence-list">{evidence.map((file, index) => <li key={file.id}><span>Evidence {index + 1}</span><Button variant="secondary" disabled={previewLoading !== null} onClick={() => void openEvidence(file)}>{previewLoading === file.id ? 'Opening…' : 'View'}</Button></li>)}</ul> : <p className="ops-muted">No accessible evidence files recorded.</p>}
        </Panel>
      </div>
      {assign && (
        <AssignmentDialog initial={task} onClose={() => setAssign(false)} />
      )}
      {pay && (
        <AdminOrderPaymentDialog order={order} onClose={() => setPay(false)} />
      )}
      {action && (
        <DeliveryActionDialog
          taskId={task.id}
          action={action}
          onClose={() => setAction(null)}
        />
      )}
      {preview && <Dialog title="Delivery evidence" onClose={() => setPreview(null)} className="delivery-evidence-dialog"><div className="admin-dialog-body"><img src={preview.url} alt="Delivery evidence preview" /><div className="admin-form-actions"><Button variant="secondary" onClick={() => setPreview(null)}>Close</Button></div></div></Dialog>}
    </>
  )
}
