import { useState, type FormEvent } from 'react'
import type { PaymentMethod, PaymentOutcome } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { Field, DetailList } from '@/components/admin/Primitives'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { makeId, money } from '@/utils/date'
export function PaymentDialog({
  orderId,
  onClose,
}: {
  orderId: string
  onClose: () => void
}) {
  const admin = useAdmin(),
    order = admin.state.orders.find((row) => row.id === orderId)
  const [id] = useState(() => makeId('PAY'))
  const [amount, setAmount] = useState(() =>
    String(order ? orderDue(order) : 0),
  )
  const [method, setMethod] = useState<PaymentMethod>('Cash'),
    [outcome, setOutcome] = useState<PaymentOutcome>('Succeeded'),
    [reference, setReference] = useState(''),
    [error, setError] = useState('')
  if (!order) return null
  const customer = admin.state.customers.find(
    (row) => row.id === order.customerId,
  )!
  function submit(event: FormEvent) {
    event.preventDefault()
    const result = admin.operate({
      type: 'payment',
      id,
      orderId,
      amount: Number(amount),
      method,
      outcome,
      reference,
    })
    if (result.error) {
      setError(result.error)
      return
    }
    onClose()
  }
  return (
    <Dialog
      title={`Record payment · ${order.id}`}
      onClose={onClose}
      className="admin-dialog"
    >
      <form className="admin-dialog-body" onSubmit={submit}>
        <DetailList
          items={[
            ['Customer', order.snapshot.customer],
            ['Current balance due', money(orderDue(order))],
            ['Available wallet', money(customer.wallet)],
          ]}
        />
        <div className="admin-form-grid">
          <Field label="Amount (INR)">
            <input
              autoFocus
              type="number"
              inputMode="decimal"
              min="0.01"
              max={orderDue(order)}
              step="0.01"
              required
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          </Field>
          <Field label="Payment method">
            <select
              value={method}
              onChange={(event) => {
                setMethod(event.target.value as PaymentMethod)
                setOutcome('Succeeded')
              }}
            >
              {['Cash', 'UPI', 'Card', 'Bank transfer', 'Wallet'].map(
                (value) => (
                  <option key={value}>{value}</option>
                ),
              )}
            </select>
          </Field>
        </div>
        <Field label="Reference / receipt note (optional)">
          <input
            maxLength={100}
            value={reference}
            onChange={(event) => setReference(event.target.value)}
          />
        </Field>
        {!['Cash', 'Wallet'].includes(method) && (
          <Field label="Demo payment result">
            <select
              value={outcome}
              onChange={(event) =>
                setOutcome(event.target.value as PaymentOutcome)
              }
            >
              <option>Succeeded</option>
              <option>Failed</option>
              <option>Cancelled</option>
            </select>
          </Field>
        )}
        <p className="admin-callout">
          Partial payments are supported. Failed/cancelled attempts stay in
          history without changing balances. No real payment is processed.
        </p>
        {error && (
          <p role="alert" className="admin-form-error">
            {error}
          </p>
        )}
        <div className="admin-form-actions">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Record demo payment</Button>
        </div>
      </form>
    </Dialog>
  )
}
