import { useState, type FormEvent } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { Field, DetailList } from '@/components/admin/Primitives'
import { refundRemaining } from '../utils/finance'
import { makeId, money } from '@/utils/date'
export function RefundDialog({
  paymentId,
  onClose,
}: {
  paymentId: string
  onClose: () => void
}) {
  const admin = useAdmin(),
    payment = admin.state.payments.find((row) => row.id === paymentId)
  const [id] = useState(() => makeId('RF')),
    [amount, setAmount] = useState(
      String(refundRemaining(admin.state, paymentId)),
    ),
    [destination, setDestination] = useState<'Original method' | 'Wallet'>(
      payment?.method === 'Wallet' ? 'Wallet' : 'Original method',
    ),
    [reason, setReason] = useState(''),
    [error, setError] = useState('')
  if (!payment) return null
  function submit(event: FormEvent) {
    event.preventDefault()
    const result = admin.operate({
      type: 'refund',
      id,
      paymentId,
      amount: Number(amount),
      destination,
      reason,
    })
    if (result.error) {
      setError(result.error)
      return
    }
    onClose()
  }
  return (
    <Dialog
      title="Record a demo refund"
      onClose={onClose}
      className="admin-dialog"
    >
      <form className="admin-dialog-body" onSubmit={submit}>
        <DetailList
          items={[
            ['Payment', payment.id],
            ['Method', payment.method],
            [
              'Refundable remaining',
              money(refundRemaining(admin.state, paymentId)),
            ],
          ]}
        />
        <Field label="Refund amount (INR)">
          <input
            autoFocus
            type="number"
            min="0.01"
            max={refundRemaining(admin.state, paymentId)}
            step="0.01"
            required
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </Field>
        <Field label="Refund destination">
          <select
            value={destination}
            onChange={(event) =>
              setDestination(event.target.value as typeof destination)
            }
          >
            <option disabled={payment.method === 'Wallet'}>
              Original method
            </option>
            <option>Wallet</option>
          </select>
        </Field>
        <Field label="Reason">
          <textarea
            required
            minLength={3}
            maxLength={300}
            rows={3}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
        <p className="admin-callout">
          Refunds cannot exceed this payment’s remaining refundable amount.
          Wallet-funded payments return to the wallet. Refunds do not reopen an
          invoice balance; cancellation is handled separately.
        </p>
        {error && (
          <p className="admin-form-error" role="alert">
            {error}
          </p>
        )}
        <div className="admin-form-actions">
          <Button variant="secondary" onClick={onClose}>
            Keep payment
          </Button>
          <Button type="submit">Record demo refund</Button>
        </div>
      </form>
    </Dialog>
  )
}
