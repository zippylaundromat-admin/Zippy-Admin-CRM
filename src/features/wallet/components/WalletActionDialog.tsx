import { useState, type FormEvent } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/admin/Primitives'
import { recordCrmWalletChange } from '@/features/crm/wallet/data/crmWalletRepository'
import { money } from '@/utils/date'

export function WalletActionDialog({ customerId, kind, onClose, onSaved, initialBranch }: {
  customerId: string; kind: 'topup' | 'adjustment'; onClose: () => void; onSaved?: () => Promise<boolean>; initialBranch?: string
}) {
  const admin = useAdmin()
  const customer = admin.state.customers.find(row => row.id === customerId)
  const accounts = customer?.branchAccounts?.filter(row => row.status === 'Active' && (admin.branchId === 'all' || row.branchId === admin.branchId)) ?? []
  const [requestId] = useState(() => crypto.randomUUID())
  const [amount, setAmount] = useState('')
  const [direction, setDirection] = useState<'Credit' | 'Debit'>('Credit')
  const [reason, setReason] = useState('')
  const [branchId, setBranchId] = useState(initialBranch ?? (admin.branchId !== 'all' ? admin.branchId : customer?.branchId ?? ''))
  const [saving, setSaving] = useState(false), [saved, setSaved] = useState(false), [error, setError] = useState('')
  if (!customer) return null
  const account = accounts.find(row => row.branchId === branchId)
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving || saved) return
    if (!account) { setError('Choose an active customer branch wallet.'); return }
    if (direction === 'Debit' && kind === 'adjustment' && Number(amount) > account.wallet) {
      setError(`Enter no more than the available ${money(account.wallet)}.`); return
    }
    setSaving(true); setError('')
    try {
      await recordCrmWalletChange({ customerId, branchId, amount: Number(amount), reason, action: kind === 'topup' ? 'topup' : direction === 'Credit' ? 'credit' : 'debit', requestId })
      setSaved(true)
      await Promise.all([admin.refreshOrders({ silent: true }), onSaved?.()])
      admin.notify('Wallet ledger updated.')
      onClose()
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to save wallet change. Refresh before retrying.') }
    finally { setSaving(false) }
  }
  return <Dialog title={kind === 'topup' ? 'Cash wallet top-up' : 'Record a wallet adjustment'} onClose={onClose} className="admin-dialog">
    <form className="admin-dialog-body" onSubmit={event => void submit(event)}>
      <p>{customer.name} · Available balance <strong>{money(account?.wallet ?? 0)}</strong></p>
      <Field label="Recording branch"><select required value={branchId} disabled={saving} onChange={event => setBranchId(event.target.value)}><option value="">Choose a branch</option>{accounts.map(row => <option key={row.branchId} value={row.branchId}>{admin.state.branches.find(branch => branch.id === row.branchId)?.name ?? 'Branch'}</option>)}</select></Field>
      <Field label="Amount (INR)"><input autoFocus type="number" min="0.01" max={kind === 'adjustment' && direction === 'Debit' ? account?.wallet : undefined} step="0.01" required value={amount} disabled={saving} onChange={event => setAmount(event.target.value)} /></Field>
      {kind === 'adjustment' && <Field label="Adjustment direction"><select value={direction} disabled={saving} onChange={event => setDirection(event.target.value as 'Credit' | 'Debit')}><option>Credit</option><option>Debit</option></select></Field>}
      <Field label={kind === 'topup' ? 'Cash receipt reference' : 'Adjustment reason'}><textarea required minLength={3} maxLength={500} rows={2} value={reason} disabled={saving} onChange={event => setReason(event.target.value)} /></Field>
      <p className="admin-callout">{kind === 'topup' ? 'This cash receipt credits the selected branch wallet through Supabase.' : 'The adjustment is recorded in the branch wallet ledger.'}</p>
      {error && <p className="admin-form-error" role="alert">{error}</p>}
      <div className="admin-form-actions"><Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving || saved || !account}>{saving ? 'Saving…' : kind === 'topup' ? 'Record cash top-up' : 'Record adjustment'}</Button></div>
    </form>
  </Dialog>
}
