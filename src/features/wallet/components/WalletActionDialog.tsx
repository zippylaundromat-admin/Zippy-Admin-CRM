import { useState, type FormEvent } from 'react'
import type { PaymentMethod, PaymentOutcome } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/admin/Primitives'
import { makeId, money } from '@/utils/date'
export function WalletActionDialog({
  customerId,
  kind,
  onClose,
}: {
  customerId: string
  kind: 'topup' | 'adjustment'
  onClose: () => void
}) {
  const admin = useAdmin(),
    customer = admin.state.customers.find((row) => row.id === customerId)
  const [id] = useState(() => makeId(kind === 'topup' ? 'PAY' : 'WL')),
    [amount, setAmount] = useState('500'),
    [direction, setDirection] = useState('Credit'),
    [method, setMethod] = useState<Exclude<PaymentMethod, 'Wallet'>>('UPI'),
    [outcome, setOutcome] = useState<PaymentOutcome>('Succeeded'),
    [reason, setReason] = useState(''),
    [branchId, setBranchId] = useState(customer?.branchId ?? ''),
    [error, setError] = useState('')
  if (!customer) return null
  function submit(event: FormEvent) {
    event.preventDefault()
    const result =
      kind === 'topup'
        ? admin.operate({
            type: 'topup',
            id,
            customerId,
            branchId,
            amount: Number(amount),
            method,
            outcome,
            reference: reason,
          })
        : admin.operate({
            type: 'adjustWallet',
            id,
            customerId,
            branchId,
            amount: Number(amount) * (direction === 'Debit' ? -1 : 1),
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
      title={
        kind === 'topup'
          ? 'A little extra in the wallet.'
          : 'Record a wallet adjustment'
      }
      onClose={onClose}
      className="admin-dialog"
    >
      <form className="admin-dialog-body" onSubmit={submit}>
        <p>
          {customer.name} · Available balance{' '}
          <strong>{money(customer.wallet)}</strong>
        </p>
        <Field label="Amount (INR)">
          <input
            autoFocus
            type="number"
            min="0.01"
            max={1000000}
            step="0.01"
            required
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </Field>
        <Field label="Recording branch">
          <select
            required
            value={branchId}
            onChange={(event) => setBranchId(event.target.value)}
          >
            {admin.state.branches.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </select>
        </Field>
        {kind === 'topup' ? (
          <>
            <Field label="Top-up payment method">
              <select
                value={method}
                onChange={(event) => {
                  setMethod(event.target.value as typeof method)
                  setOutcome('Succeeded')
                }}
              >
                {['Cash', 'UPI', 'Card', 'Bank transfer'].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </Field>
            {method !== 'Cash' && (
              <Field label="Demo result">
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
          </>
        ) : (
          <Field label="Adjustment direction">
            <select
              value={direction}
              onChange={(event) => setDirection(event.target.value)}
            >
              <option>Credit</option>
              <option>Debit</option>
            </select>
          </Field>
        )}
        <Field
          label={
            kind === 'topup'
              ? 'Payment reference (optional)'
              : 'Adjustment reason'
          }
        >
          <textarea
            required={kind === 'adjustment'}
            minLength={kind === 'adjustment' ? 3 : undefined}
            maxLength={200}
            rows={2}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
        <p className="admin-callout">
          {kind === 'topup'
            ? 'Only a successful demo top-up credits this wallet and records cash inflow. No real payment is taken.'
            : 'Adjustments are administrative ledger entries, not new cash collections. Debits cannot overdraw the wallet.'}
        </p>
        {error && (
          <p className="admin-form-error" role="alert">
            {error}
          </p>
        )}
        <div className="admin-form-actions">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">
            {kind === 'topup' ? 'Record demo top-up' : 'Record adjustment'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
