import { useState, type FormEvent } from 'react'
import type { AdminOrder } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { money } from '@/utils/date'
import { updateCrmOrderProcessing } from '@/features/orders/data/ordersRepository'
import { Dialog } from '../../components/CrmDialog'
import { useCrmAccess } from '../../access/CrmAccessContext'

export type CrmProcessingAction = 'confirm' | 'receive' | 'start_cleaning' | 'quality_check' | 'ready' | 'complete_counter'

export function nextProcessingAction(order: AdminOrder): { action: CrmProcessingAction; label: string } | null {
  switch (order.processingStatus) {
    case 'placed':
      return order.mode === 'Branch drop-off' ? { action: 'receive', label: 'Confirm receipt' } : null
    case 'confirmed':
      return order.mode === 'Branch drop-off' ? { action: 'receive', label: 'Confirm receipt' } : null
    case 'received':
      return { action: 'start_cleaning', label: 'Start processing' }
    case 'cleaning':
      return { action: 'quality_check', label: 'Complete quality check' }
    case 'quality_check':
      return { action: 'ready', label: 'Mark ready' }
    case 'ready':
      return order.mode === 'Branch drop-off' ? { action: 'complete_counter', label: 'Confirm handover' } : null
    default:
      return null
  }
}

export function canCancelCrmOrder(order: AdminOrder) {
  return order.backendId
    ? ['placed', 'confirmed', 'scheduled'].includes(order.processingStatus ?? '')
    : ['Pending', 'In progress'].includes(order.status)
}

/** Branch review happens before rider assignment and uses the same protected order RPC. */
export function CrmOrderReviewDialog({ order, action, onClose }: {
  order: AdminOrder
  action: 'accept' | 'reject'
  onClose: () => void
}) {
  const admin = useAdmin(), access = useCrmAccess()
  const [reason, setReason] = useState(''), [error, setError] = useState(''), [saving, setSaving] = useState(false)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving) return
    if (action === 'reject' && reason.trim().length < 3) {
      setError('Enter a rejection reason of at least 3 characters.')
      return
    }
    if (!order.backendId || !access.can('orders', 'manage', order.branchId)) {
      setError('You do not have permission to review this order.')
      return
    }
    setSaving(true)
    try {
      await updateCrmOrderProcessing({
        orderId: order.backendId,
        expectedVersion: order.version ?? 1,
        action,
        reason: reason.trim(),
      })
      await admin.refreshOrders({ silent: true, orderIds: [order.backendId] })
      admin.notify(action === 'accept' ? 'Order accepted.' : 'Order rejected and reason recorded.')
      onClose()
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Unable to update this order. Refresh and try again.')
    } finally {
      setSaving(false)
    }
  }

  return <Dialog title={action === 'accept' ? 'Accept order?' : 'Reject order?'} onClose={onClose}>
    <form className="crm-form" onSubmit={submit}>
      <p>{order.orderNumber || order.id} · {order.snapshot.customer}</p>
      {action === 'accept'
        ? <p className="crm-branch-note">Once accepted, this order will appear in Rider Assignments for rider allocation.</p>
        : <label>Rejection reason<textarea required minLength={3} maxLength={300} autoFocus value={reason} onChange={event => setReason(event.target.value)} placeholder="Tell the customer why this order cannot be accepted." /></label>}
      {error && <p className="crm-error" role="alert">{error}</p>}
      <div className="crm-dialog-actions"><button type="button" className="crm-button crm-button-light" onClick={onClose}>Cancel</button><button type="submit" className="crm-button" disabled={saving}>{saving ? 'Saving…' : action === 'accept' ? 'Accept order' : 'Reject order'}</button></div>
    </form>
  </Dialog>
}

/** Processing actions stay in the order view; rider milestones stay in Rider Assignments. */
export function CrmStatusDialog({ order, action, onClose }: { order: AdminOrder; action: 'advance' | 'cancel'; onClose: () => void }) {
  const admin = useAdmin(), access = useCrmAccess()
  const next = action === 'advance' ? nextProcessingAction(order) : null
  const [reason, setReason] = useState(''), [ack, setAck] = useState(false), [error, setError] = useState(''), [saving, setSaving] = useState(false)
  const needsAck = action === 'advance' && next?.action === 'complete_counter'
  const title = action === 'cancel' ? 'Cancel order?' : next ? next.label : 'Advance order'

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving) return
    if (action === 'advance' && !next) { setError('This order is waiting for the next rider or branch milestone.'); return }
    if (action === 'cancel' && reason.trim().length < 3) { setError('Enter a cancellation reason of at least 3 characters.'); return }
    if (!order.backendId) { setError('This order is not linked to a Supabase booking. Refresh the order before continuing.'); return }
    if (needsAck && !ack) { setError('Acknowledge the outstanding balance to continue.'); return }
    setSaving(true)
    try {
      await updateCrmOrderProcessing({
        orderId: order.backendId,
        expectedVersion: order.version ?? 1,
        action: action === 'cancel' ? 'cancel' : next!.action,
        reason: reason.trim(),
        ...(next?.action === 'complete_counter' ? { counterHandoverConfirmed: ack } : {}),
      })
      await admin.refreshOrders({ silent: true, orderIds: [order.backendId] })
      admin.notify(action === 'cancel' ? 'Order cancelled.' : `${next!.label} saved.`)
      onClose()
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Unable to save this order stage. Refresh and try again.')
    } finally {
      setSaving(false)
    }
  }

  return <Dialog title={title} onClose={onClose}><form className="crm-form" onSubmit={submit}>
    <p>{order.id} · {order.snapshot.customer}</p>
    {action === 'cancel' && <><label>Cancellation reason<textarea required minLength={3} maxLength={300} value={reason} onChange={event => setReason(event.target.value)} /></label><p>Recorded payments remain in history and are not automatically refunded.</p></>}
    {action === 'advance' && next && <p className="crm-branch-note">Current stage: {order.processingStatus?.replace(/_/g, ' ') ?? order.status}. This action is recorded atomically in Supabase.</p>}
    {needsAck && <label className="crm-check-row"><input type="checkbox" required checked={ack} onChange={event => setAck(event.target.checked)} /><span>{orderDue(order) > 0 ? `I acknowledge ${money(orderDue(order))} remains outstanding and confirm customer handover.` : 'I confirm the customer handover.'}</span></label>}
    {error && <p className="crm-error" role="alert">{error}</p>}
    <div className="crm-dialog-actions"><button type="button" className="crm-button crm-button-light" onClick={onClose}>Cancel</button><button type="submit" className="crm-button" disabled={saving || !access.can('orders', 'manage', order.branchId) || (action === 'advance' && !next)}>{saving ? 'Saving…' : 'Confirm'}</button></div>
  </form></Dialog>
}
