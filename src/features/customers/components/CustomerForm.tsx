import { useState, type FormEvent } from 'react'
import type { AdminCustomer } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/admin/Primitives'
import { saveAdminCustomer } from '../data/customersRepository'

export function CustomerForm({ initial, onClose }: { initial: AdminCustomer | null; onClose: () => void }) {
  const admin = useAdmin()
  const currentAddress = initial?.addresses?.find(address => address.isDefault) ?? initial?.addresses?.[0]
  const [draft, setDraft] = useState(() => ({
    name: initial?.name ?? '', phone: initial?.phone ?? '', email: initial?.email ?? '',
    branchId: initial?.branchId || (admin.branchId !== 'all' ? admin.branchId : admin.state.branches.find(branch => branch.status === 'Active')?.id ?? ''),
    segment: initial?.segment ?? 'Regular' as AdminCustomer['segment'], status: initial?.status ?? 'Active' as AdminCustomer['status'],
    notes: initial?.notes ?? '', street: currentAddress?.street ?? '', locality: currentAddress?.locality ?? '',
    city: currentAddress?.city ?? '', state: currentAddress?.state ?? '', pincode: currentAddress?.pincode ?? '',
  }))
  const [addressChanged, setAddressChanged] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  function update(key: keyof typeof draft, value: string) {
    setDraft(previous => ({ ...previous, [key]: value }))
    if (['street', 'locality', 'city', 'state', 'pincode'].includes(key)) setAddressChanged(true)
    setError('')
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving) return
    if (!/^[6-9]\d{9}$/.test(draft.phone) || !draft.branchId ||
        ((!initial || addressChanged) && (!/^\d{6}$/.test(draft.pincode) || draft.street.trim().length < 8 || draft.locality.trim().length < 2 || draft.city.trim().length < 2 || draft.state.trim().length < 2))) {
      setError('Enter a valid mobile, branch and complete address with a 6-digit PIN.')
      return
    }
    setSaving(true)
    try {
      await saveAdminCustomer({
        ...(initial ? { id: initial.id } : {}), name: draft.name.trim(), phone: draft.phone, email: draft.email.trim().toLowerCase(),
        branch_id: draft.branchId, segment: draft.segment, status: draft.status, notes: draft.notes.trim(),
        address_changed: !initial || addressChanged,
        address: { ...(currentAddress ? { id: currentAddress.id } : {}), street: draft.street.trim(), locality: draft.locality.trim(),
          city: draft.city.trim(), state: draft.state.trim(), pincode: draft.pincode.trim() },
      })
      await admin.refreshOrders({ silent: true })
      admin.notify(initial ? 'Customer updated.' : 'Customer added.')
      onClose()
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Unable to save customer. Refresh and try again.')
    } finally { setSaving(false) }
  }
  return <Dialog title={initial ? 'Edit customer' : 'Add customer'} onClose={() => { if (!saving) onClose() }} className="admin-dialog admin-dialog-wide">
    <form className="admin-dialog-body" onSubmit={event => void submit(event)}>
      <div className="admin-form-grid">
        <Field label="Full name"><input autoFocus required minLength={2} maxLength={80} value={draft.name} onChange={event => update('name', event.target.value)} /></Field>
        <Field label="Mobile number"><input required type="tel" inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} value={draft.phone} onChange={event => update('phone', event.target.value.replace(/\D/g, ''))} /></Field>
        <Field label="Email address"><input required type="email" maxLength={254} value={draft.email} onChange={event => update('email', event.target.value)} /></Field>
        <Field label="Branch"><select required value={draft.branchId} disabled={!!initial?.branchId} onChange={event => update('branchId', event.target.value)}>
          {!draft.branchId && <option value="">Choose branch</option>}
          {admin.state.branches.filter(branch => branch.status === 'Active' || branch.id === initial?.branchId).map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
        </select></Field>
        <Field label="Customer segment"><select value={draft.segment} onChange={event => update('segment', event.target.value)}><option>Regular</option><option>VIP</option><option>Corporate</option></select></Field>
        <Field label="Account status"><select value={draft.status} onChange={event => update('status', event.target.value)}><option>Active</option><option>Inactive</option></select></Field>
        <div className="admin-full-field"><Field label="Street address"><input required={!initial} minLength={8} maxLength={300} value={draft.street} onChange={event => update('street', event.target.value)} /></Field></div>
        <Field label="Locality"><input required={!initial} maxLength={100} value={draft.locality} onChange={event => update('locality', event.target.value)} /></Field>
        <Field label="City"><input required={!initial} maxLength={100} value={draft.city} onChange={event => update('city', event.target.value)} /></Field>
        <Field label="State"><input required={!initial} maxLength={100} value={draft.state} onChange={event => update('state', event.target.value)} /></Field>
        <Field label="PIN code"><input required={!initial} inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={draft.pincode} onChange={event => update('pincode', event.target.value.replace(/\D/g, ''))} /></Field>
        <div className="admin-full-field"><Field label="Internal notes (optional)"><textarea maxLength={1000} rows={3} value={draft.notes} onChange={event => update('notes', event.target.value)} /></Field></div>
      </div>
      {initial && <p className="admin-callout">Contact details linked to a sign-in identity cannot be changed here. Other profile and branch details can be saved.</p>}
      {!initial && <p className="admin-callout">A customer profile is created without a sign-in invitation or message.</p>}
      {error && <p role="alert" className="admin-form-error">{error}</p>}
      <div className="admin-form-actions"><Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving}>{saving ? 'Saving…' : initial ? 'Save customer changes' : 'Add customer'}</Button></div>
    </form>
  </Dialog>
}
