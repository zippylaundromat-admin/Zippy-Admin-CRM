import { useRef, useState, type FormEvent } from 'react'
import type { AdminOrder, PaymentMethod } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { money } from '@/utils/date'
import { Dialog } from '../components/CrmDialog'
import { useCrmAccess } from '../access/CrmAccessContext'
import type { CrmRoute } from '../delivery/crmDeliveryRepository'
import { recordCrmOrderPayment } from '../orders/data/crmOrderPaymentRepository'
import { readableReference } from '../utils/references'

type Method = Exclude<PaymentMethod, 'Wallet'>
const methods: Method[] = ['Cash', 'UPI', 'Card', 'Bank transfer']

export function CrmCollectionsPaymentDialog({ order, onClose, onSaved }: {
  order: AdminOrder
  onClose: () => void
  onSaved: () => Promise<boolean>
}) {
  const admin = useAdmin(), access = useCrmAccess(), submitted = useRef(false)
  const routes = admin.state.deliveries.filter((task): task is CrmRoute =>
    task.orderId === order.id && task.branchId === order.branchId && task.kind === 'Delivery' &&
    'remoteStatus' in task && typeof task.remoteStatus === 'string' && !!task.agentId &&
    ['on_the_way', 'arrived', 'customer_handover'].includes(task.remoteStatus))
  const [requestId] = useState(() => crypto.randomUUID())
  const [amount, setAmount] = useState(() => orderDue(order).toFixed(2))
  const [method, setMethod] = useState<Method>('Cash')
  const [reference, setReference] = useState('')
  const [routeId, setRouteId] = useState('')
  const [acknowledgedDeposit, setAcknowledgedDeposit] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const due = orderDue(order), amountNumber = Number(amount), amountPaise = Math.round(amountNumber * 100)
  const canRecord = !!order.backendId && !!order.customerId && access.canBranch(order.branchId) && access.can('payments', 'manage', order.branchId)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving || saved || submitted.current) return
    setError('')
    if (!canRecord) { setError('Your role cannot record payments for this branch.'); return }
    if (!Number.isFinite(amountNumber) || amountPaise <= 0 || Math.abs(amountNumber * 100 - amountPaise) > 0.000001 || amountPaise > Math.round(due * 100)) {
      setError(`Enter an amount greater than zero and no more than the current balance of ${money(due)}.`); return
    }
    if (!order.invoiceIssued && !acknowledgedDeposit) { setError('Confirm that this payment is a deposit against the current estimate.'); return }
    if (reference.trim().length < 1 || reference.trim().length > 100) { setError('Enter a receipt or transaction reference (up to 100 characters).'); return }
    const route = routeId ? routes.find(row => row.id === routeId) : undefined
    if (routeId && !route) { setError('Refresh the delivery assignment and select an eligible active route.'); return }

    submitted.current = true
    setSaving(true)
    try {
      const result = await recordCrmOrderPayment({
        order, amountPaise, method, reference, isDeposit: !order.invoiceIssued, requestId,
        ...(route ? { fulfillmentId: route.backendId ?? route.id } : {}),
      })
      setSaved(true)
      const refreshed = await onSaved()
      admin.notify(result.status === 'succeeded' ? 'Cash collection recorded.' : 'Payment recorded and awaiting confirmation.')
      if (!refreshed) setError('The payment was recorded, but Collections could not refresh yet. It will update when the live order event arrives.')
    } catch (problem) {
      submitted.current = false
      setError(problem instanceof Error ? problem.message : 'Unable to record this payment. Refresh and try again.')
    } finally { setSaving(false) }
  }

  return <Dialog title="Record collection" onClose={onClose} className="crm-dialog crm-orders-payment-dialog">
    <form className="crm-form" onSubmit={event => void submit(event)}>
      <p>{order.id} · {order.snapshot.customer}</p>
      <div className="crm-financial-cards"><div><span>Current balance</span><strong>{money(due)}</strong></div><div><span>Payments recorded</span><strong>{money(order.paid)}</strong></div></div>
      {due <= 0 ? <p className="crm-branch-note">There is no outstanding balance to collect.</p> : <>
        <div className="crm-form-grid">
          <label>Amount (INR)<input autoFocus type="number" required min="0.01" max={due.toFixed(2)} step="0.01" value={amount} disabled={saved} onChange={event => setAmount(event.target.value)} /></label>
          <label>Method<select value={method} disabled={saved} onChange={event => setMethod(event.target.value as Method)}>{methods.map(value => <option key={value}>{value}</option>)}</select></label>
        </div>
        <label>Collected by<select value={routeId} disabled={saved} onChange={event => setRouteId(event.target.value)}>
          <option value="">Counter / no rider</option>
          {routes.map(route => <option value={route.id} key={route.id}>{route.riderName || admin.state.agents.find(agent => agent.id === route.agentId)?.name || 'Rider'} · Delivery · {readableReference(route.id, 'DLV')}</option>)}
        </select></label>
        <label>Unique receipt / transaction reference<input required maxLength={100} value={reference} disabled={saved} onChange={event => setReference(event.target.value)} placeholder={method === 'Cash' ? 'Cash receipt number' : 'Transaction reference'} /></label>
        {!order.invoiceIssued && <label className="crm-check-row"><input type="checkbox" checked={acknowledgedDeposit} disabled={saved} onChange={event => setAcknowledgedDeposit(event.target.checked)} /><span>This is a deposit against the current estimate; the final invoice may change the balance.</span></label>}
        {method !== 'Cash' && <p className="crm-branch-note">This method is recorded as pending until its payment confirmation is received.</p>}
      </>}
      {saved && <p className="crm-branch-note" role="status">The existing payment RPC confirmed this collection. No local receipt was added.</p>}
      {error && <p className={saved ? 'crm-branch-note' : 'crm-error'} role={saved ? 'status' : 'alert'}>{error}</p>}
      <div className="crm-dialog-actions"><button type="button" className="crm-button crm-button-light" onClick={onClose}>Close</button>{!saved && <button type="submit" className="crm-button" disabled={saving || !canRecord || due <= 0}>{saving ? 'Recording…' : 'Confirm collection'}</button>}</div>
    </form>
  </Dialog>
}
