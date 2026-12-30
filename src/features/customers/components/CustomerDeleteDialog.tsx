import { useState, type FormEvent } from 'react'
import type { AdminCustomer } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/admin/Primitives'
import { softDeleteAdminCustomer } from '../data/customersRepository'

export function CustomerDeleteDialog({ customer, onClose, onDeleted }: {
  customer: AdminCustomer; onClose: () => void; onDeleted?: () => void
}) {
  const admin = useAdmin()
  const [confirmation, setConfirmation] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving) return
    if (confirmation !== customer.name) { setError('Enter the exact customer name to confirm.'); return }
    setSaving(true)
    try {
      await softDeleteAdminCustomer(customer.id, confirmation)
      await admin.refreshOrders({ silent: true })
      admin.notify('Customer access deactivated. Linked records were retained.')
      onDeleted?.()
      onClose()
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Unable to deactivate customer. Refresh and try again.')
    } finally { setSaving(false) }
  }
  return <Dialog title="Delete customer access" onClose={() => { if (!saving) onClose() }} className="admin-dialog">
    <form className="admin-dialog-body" onSubmit={event => void submit(event)}>
      <p>This deactivates the customer account and removes its notification devices. Orders, payments, invoices and other linked records remain available for the approved retention process. Personal data is not permanently erased by this action.</p>
      <Field label={`Type ${customer.name} to confirm`}><input autoFocus required autoComplete="off" value={confirmation} onChange={event => { setConfirmation(event.target.value); setError('') }} /></Field>
      {error && <p role="alert" className="admin-form-error">{error}</p>}
      <div className="admin-form-actions"><Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving || confirmation !== customer.name}>{saving ? 'Deactivating…' : 'Deactivate customer access'}</Button></div>
    </form>
  </Dialog>
}
