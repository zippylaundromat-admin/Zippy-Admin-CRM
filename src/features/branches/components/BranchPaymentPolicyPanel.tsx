import { useState, type FormEvent } from 'react'
import type { AdminBranch, BranchPaymentPolicy } from '@/types/admin'
import { Panel, Field, Badge } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { useAdmin } from '@/features/admin/context/AdminContext'
export function BranchPaymentPolicyPanel({ branch }: { branch: AdminBranch }) {
  const admin = useAdmin()
  const [policy, setPolicy] = useState<BranchPaymentPolicy>(() => branch.paymentPolicy ?? { online: true, cashOnDelivery: true, cashAtStore: true, wallet: true, walletPercent: 50, walletMinimum: 100, clearDuesBeforeWallet: true }), [error, setError] = useState('')
  const toggles = [['online', 'Online methods · UPI, card and bank transfer'], ['cashOnDelivery', 'Cash for pickup / delivery orders'], ['cashAtStore', 'Cash for branch drop-off orders'], ['wallet', 'Customer wallet payments'], ['clearDuesBeforeWallet', 'Clear other order dues before wallet use']] as const
  function submit(event: FormEvent) { event.preventDefault(); const result = admin.operate({ type: 'branchPaymentPolicy', id: branch.id, policy }); setError(result.error ?? '') }
  return <Panel title="Customer payment policy" description="Branch-specific checkout controls from the Customer App. Changes apply to new admin payment recordings; previous receipts stay unchanged.">
    <form onSubmit={submit} className="admin-dialog-body">
      <Badge tone={branch.paymentPolicy ? 'green' : 'amber'}>{branch.paymentPolicy ? 'Custom demo policy active' : 'Not configured · existing admin payment rules apply'}</Badge>
      {toggles.map(([key, label]) => <label className="ops-acknowledgement" key={key}><input type="checkbox" checked={policy[key]} onChange={event => setPolicy({ ...policy, [key]: event.target.checked })} /><span>{label}</span></label>)}
      <div className="admin-form-grid">
        <Field label="Maximum wallet share per order (%)"><input type="number" min="1" max="100" step="1" required value={policy.walletPercent} onChange={event => setPolicy({ ...policy, walletPercent: Number(event.target.value) })} /></Field>
        <Field label="Minimum wallet balance before use (INR)"><input type="number" min="0" max="1000000" step="0.01" required value={policy.walletMinimum} onChange={event => setPolicy({ ...policy, walletMinimum: Number(event.target.value) })} /></Field>
      </div>
      {error && <p role="alert" className="admin-form-error">{error}</p>}<div className="admin-form-actions"><Button type="submit">Save demo payment policy</Button></div>
    </form>
  </Panel>
}
