import { useRef, useState, type FormEvent } from 'react'
import type { AdminOrder, PaymentMethod } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useCrmAccess } from '../../access/CrmAccessContext'
import type { CrmRoute } from '../../delivery/crmDeliveryRepository'
import { Dialog } from '../../components/CrmDialog'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { money } from '@/utils/date'
import { recordCrmOrderPayment } from '../data/crmOrderPaymentRepository'

type OrderPaymentMethod = Exclude<PaymentMethod, 'Wallet'>
const paymentMethods: OrderPaymentMethod[] = ['Cash', 'UPI', 'Card', 'Bank transfer']
export function CrmOrdersPaymentDialog({ order, onClose }: { order: AdminOrder; onClose: () => void }) {
  const admin = useAdmin()
  const access = useCrmAccess()
  const submitted = useRef(false)
  const [requestId] = useState(() => crypto.randomUUID())
  const routes = admin.state.deliveries.filter((task): task is CrmRoute =>
    task.orderId === order.id && task.branchId === order.branchId && task.kind === 'Delivery' &&
    'remoteStatus' in task && typeof task.remoteStatus === 'string' && !!task.agentId &&
    ['on_the_way', 'arrived', 'customer_handover'].includes(task.remoteStatus))
  const [amount, setAmount] = useState(() => orderDue(order).toFixed(2))
  const [method, setMethod] = useState<OrderPaymentMethod>('Cash')
  const [reference, setReference] = useState('')
  const [selectedRoute, setSelectedRoute] = useState('')
  const [depositAcknowledged, setDepositAcknowledged] = useState(false)
  const [saving, setSaving] = useState(false)
  const [savedStatus, setSavedStatus] = useState<'pending' | 'succeeded' | null>(null)
  const [error, setError] = useState('')
  const due = orderDue(order)
  const amountValue = Number(amount)
  const amountPaise = Math.round(amountValue * 100)
  const amountIsValid = Number.isFinite(amountValue) && Math.abs(amountValue * 100 - amountPaise) < 0.000001 && amountPaise > 0 && amountPaise <= Math.round(due * 100)
  const canRecord = !!order.backendId && access.canBranch(order.branchId) && access.can('payments', 'manage', order.branchId)
  const isDeposit = !order.invoiceIssued

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving || savedStatus || submitted.current) return
    setError('')
    if (!canRecord) { setError('Your role cannot record payments for this branch.'); return }
    if (!amountIsValid) { setError(`Enter an amount greater than zero and no more than the current balance of ${money(due)}.`); return }
    if (isDeposit && !depositAcknowledged) { setError('Confirm that this payment is a deposit against the current estimate.'); return }
    if (!reference.trim() || reference.trim().length > 100) { setError('Enter a receipt or transaction reference (up to 100 characters).'); return }

    submitted.current = true
    setSaving(true)
    try {
      const payment = await recordCrmOrderPayment({
        order, amountPaise, method, reference, isDeposit,
        ...(selectedRoute ? { fulfillmentId: selectedRoute } : {}),
        requestId,
      })
      setSavedStatus(payment.status)
      const refreshed = await admin.refreshOrders({ silent: true })
      if (!refreshed) {
        setError('The payment was recorded, but the order balance could not refresh yet. It will update from the live order event; refresh if it remains unchanged.')
      } else {
        admin.notify(payment.status === 'succeeded' ? 'Cash collection recorded.' : 'Payment recorded and awaiting confirmation.')
      }
    } catch (problem) {
      submitted.current = false
      setError(problem instanceof Error ? problem.message : 'Unable to record this payment. Refresh and try again.')
    } finally {
      setSaving(false)
    }
  }

  return <Dialog title="Record collection" onClose={onClose} className="crm-dialog crm-orders-payment-dialog">
    <form className="crm-form" onSubmit={event => void submit(event)}>
      <p>{order.id} · {order.snapshot.customer}</p>
      <div className="crm-financial-cards">
        <div><span>Current balance</span><strong>{money(due)}</strong></div>
        <div><span>Payments recorded</span><strong>{money(order.paid)}</strong></div>
      </div>
      {due <= 0 ? <p className="crm-branch-note">There is no outstanding balance to collect.</p> : <>
        <div className="crm-form-grid">
          <label>Amount (INR)<input autoFocus type="number" required min="0.01" max={due.toFixed(2)} step="0.01" value={amount} disabled={!!savedStatus} onChange={event => setAmount(event.target.value)} /></label>
          <label>Method<select value={method} disabled={!!savedStatus} onChange={event => setMethod(event.target.value as OrderPaymentMethod)}>{paymentMethods.map(value => <option key={value}>{value}</option>)}</select></label>
        </div>
        <label>Collected by<select value={selectedRoute} disabled={!!savedStatus} onChange={event => setSelectedRoute(event.target.value)}>
          <option value="">Counter / no rider</option>
          {routes.map(route => <option value={route.id} key={route.id}>{route.riderName || admin.state.agents.find(agent => agent.id === route.agentId)?.name || 'Rider'} · Delivery · {route.id}</option>)}
        </select></label>
        <label>Unique receipt / transaction reference<input required maxLength={100} value={reference} disabled={!!savedStatus} onChange={event => setReference(event.target.value)} placeholder={method === 'Cash' ? 'Cash receipt number' : 'Transaction reference'} /></label>
        {isDeposit && <label className="crm-check-row"><input type="checkbox" checked={depositAcknowledged} disabled={!!savedStatus} onChange={event => setDepositAcknowledged(event.target.checked)} /><span>This is a deposit against the current estimate; the final invoice may change the balance.</span></label>}
        {method !== 'Cash' && <p className="crm-branch-note">This method is recorded as pending until its payment confirmation is received.</p>}
      </>}
      {savedStatus && <p className="crm-branch-note" role="status">{savedStatus === 'succeeded' ? 'Cash payment recorded.' : 'Payment recorded and awaiting confirmation.'}</p>}
      {error && <p className={savedStatus ? 'crm-branch-note' : 'crm-error'} role={savedStatus ? 'status' : 'alert'}>{error}</p>}
      <div className="crm-dialog-actions"><button type="button" className="crm-button crm-button-light" onClick={onClose}>Close</button>
        {!savedStatus && <button type="submit" className="crm-button" disabled={saving || !canRecord || due <= 0}>{saving ? 'Recording…' : 'Confirm collection'}</button>}
      </div>
    </form>
  </Dialog>
}
