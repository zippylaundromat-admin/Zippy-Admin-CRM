import { useState, type FormEvent } from 'react'
import type { AdminOrder } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { money } from '@/utils/date'
import { Dialog } from '../../components/CrmDialog'
import { useCrmAccess } from '../../access/CrmAccessContext'

/** Branch processing only; rider milestones are read-only in CRM. */
export function CrmStatusDialog({ order, action, onClose }: { order: AdminOrder; action: 'advance' | 'cancel'; onClose: () => void }) {
  const admin = useAdmin(), access = useCrmAccess()
  const [reason, setReason] = useState(''), [ack, setAck] = useState(false), [error, setError] = useState('')
  const stages = order.mode === 'Branch drop-off' ? ['Pending', 'In progress', 'Ready', 'Delivered'] : ['Pending', 'In progress', 'Ready', 'Out for delivery', 'Delivered']
  const next = stages[stages.indexOf(order.status) + 1]
  const canAdvance = order.status === 'In progress' || (order.mode === 'Branch drop-off' && ['Pending', 'Ready'].includes(order.status))
  const needsAck = action === 'advance' && next === 'Delivered' && orderDue(order) > 0
  function submit(event: FormEvent) {
    event.preventDefault()
    if (action === 'advance' && (!canAdvance || admin.state.deliveries.some(task => task.orderId === order.id && ['Scheduled', 'On route'].includes(task.status)))) { setError('Rider progress is read only in CRM.'); return }
    if (needsAck && !ack) { setError('Acknowledge the outstanding balance to continue.'); return }
    const result = action === 'cancel' ? admin.operate({ type: 'cancelOrder', id: order.id, reason }) : admin.operate({ type: 'advance', id: order.id })
    if (result.error) setError(result.error); else onClose()
  }
  return <Dialog title={action === 'cancel' ? 'Cancel order?' : `Move order to ${next ?? 'next stage'}`} onClose={onClose}><form className="crm-form" onSubmit={submit}>
    <p>{order.id} · {order.snapshot.customer}</p>
    {action === 'cancel' && <><label>Cancellation reason<textarea required minLength={3} maxLength={300} value={reason} onChange={event => setReason(event.target.value)} /></label><p>Recorded payments remain in history and are not automatically refunded.</p></>}
    {needsAck && <label className="crm-check-row"><input type="checkbox" required checked={ack} onChange={event => setAck(event.target.checked)} /><span>I acknowledge {money(orderDue(order))} remains outstanding.</span></label>}
    {error && <p className="crm-error" role="alert">{error}</p>}
    <div className="crm-dialog-actions"><button type="button" className="crm-button crm-button-light" onClick={onClose}>Cancel</button><button type="submit" className="crm-button" disabled={!access.can('orders', 'manage') || (action === 'advance' && !canAdvance)}>Confirm</button></div>
  </form></Dialog>
}
