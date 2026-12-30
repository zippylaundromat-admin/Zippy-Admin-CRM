import { useState, type FormEvent } from 'react'
import type { AdminOrder, PaymentMethod } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { Field, DetailList } from '@/components/admin/Primitives'
import { orderDue } from '../utils/orderPricing'
import { money } from '@/utils/date'
import { recordCrmOrderPayment } from '@/features/crm/orders/data/crmOrderPaymentRepository'

type OrderPaymentMethod = Exclude<PaymentMethod, 'Wallet'>

export function AdminOrderPaymentDialog({ order, onClose }: { order: AdminOrder; onClose: () => void }) {
  const admin = useAdmin()
  const [requestId] = useState(() => crypto.randomUUID())
  const [amount, setAmount] = useState(() => orderDue(order).toFixed(2))
  const [method, setMethod] = useState<OrderPaymentMethod>('Cash')
  const [reference, setReference] = useState('')
  const [depositAcknowledged, setDepositAcknowledged] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const due = orderDue(order)
  const amountValue = Number(amount)
  const amountPaise = Math.round(amountValue * 100)
  const amountIsValid = Number.isFinite(amountValue) && Math.abs(amountValue * 100 - amountPaise) < 0.000001 && amountPaise > 0 && amountPaise <= Math.round(due * 100)
  const isDeposit = !order.invoiceIssued
  const customer = admin.state.customers.find(row => row.id === order.customerId)
  const branchWallet = customer?.branchAccounts?.find(account => account.branchId === order.branchId)?.wallet ?? 0

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving) return
    setError('')
    if (!order.backendId || !order.customerId || !order.branchId) {
      setError('This order is missing its Supabase payment context. Refresh and try again.')
      return
    }
    if (!amountIsValid) {
      setError(`Enter an amount greater than zero and no more than the current balance of ${money(due)}.`)
      return
    }
    if (!reference.trim() || reference.trim().length > 100) {
      setError('Enter a unique receipt or transaction reference (up to 100 characters).')
      return
    }
    if (isDeposit && !depositAcknowledged) {
      setError('Confirm that this payment is a deposit against the current estimate.')
      return
    }
    setSaving(true)
    try {
      const payment = await recordCrmOrderPayment({ order, amountPaise, method, reference, isDeposit, requestId })
      const refreshed = await admin.refreshOrders({ silent: true })
      admin.notify(payment.status === 'succeeded'
        ? refreshed ? 'Cash collection recorded.' : 'Cash collection recorded. The order balance will refresh shortly.'
        : refreshed ? 'Payment recorded and awaiting confirmation.' : 'Payment recorded. The order will refresh shortly.')
      onClose()
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Unable to record this payment. Refresh and try again.')
    } finally {
      setSaving(false)
    }
  }

  return <Dialog title={`Record payment · ${order.id}`} onClose={onClose} className="admin-dialog">
    <form className="admin-dialog-body" onSubmit={event => void submit(event)}>
      <DetailList items={[
        ['Customer', order.snapshot.customer],
        ['Current balance due', money(due)],
        ['Branch wallet balance', money(branchWallet)],
      ]} />
      {due <= 0 ? <p className="admin-callout">There is no outstanding balance to collect.</p> : <>
        <div className="admin-form-grid">
          <Field label="Amount (INR)"><input autoFocus type="number" inputMode="decimal" min="0.01" max={due.toFixed(2)} step="0.01" required value={amount} disabled={saving} onChange={event => setAmount(event.target.value)} /></Field>
          <Field label="Payment method"><select value={method} disabled={saving} onChange={event => setMethod(event.target.value as OrderPaymentMethod)}>{['Cash', 'UPI', 'Card', 'Bank transfer'].map(value => <option key={value}>{value}</option>)}</select></Field>
        </div>
        <Field label="Unique receipt / transaction reference"><input required maxLength={100} value={reference} disabled={saving} onChange={event => setReference(event.target.value)} placeholder={method === 'Cash' ? 'Cash receipt number' : 'Transaction reference'} /></Field>
        {isDeposit && <label className="admin-order-payment-check"><input type="checkbox" checked={depositAcknowledged} disabled={saving} onChange={event => setDepositAcknowledged(event.target.checked)} /><span>This is a deposit against the current estimate; the final invoice may change the balance.</span></label>}
        {method !== 'Cash' && <p className="admin-callout">This method is recorded as pending until its payment confirmation is received.</p>}
      </>}
      {error && <p role="alert" className="admin-form-error">{error}</p>}
      <div className="admin-form-actions"><Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>{due > 0 && <Button type="submit" disabled={saving}>{saving ? 'Recording…' : 'Record payment'}</Button>}</div>
    </form>
  </Dialog>
}
