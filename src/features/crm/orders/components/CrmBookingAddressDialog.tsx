import { useRef, useState, type FormEvent } from 'react'
import { BranchLocationPicker } from '@/features/branches/components/BranchLocationPicker'
import type { AdminCustomer } from '@/types/admin'
import { Dialog } from '../../components/CrmDialog'
import { saveBookingAddress, type BookingAddress } from '../data/crmBookingRepository'
import './crm-booking-address-dialog.css'

export function CrmBookingAddressDialog({ branchId, customer, address, onClose, onSaved }: {
  branchId: string
  customer: AdminCustomer
  address: BookingAddress | null
  onClose: () => void
  onSaved: (address: BookingAddress) => void
}) {
  const [draft, setDraft] = useState<BookingAddress>(() => address ?? {
    id: crypto.randomUUID(), label: 'Home', recipient: customer.name,
    phone: customer.phoneE164 || customer.phone, street: '', locality: '', city: '',
    state: '', pincode: '', landmark: '', latitude: null, longitude: null, isDefault: false,
  })
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const [error, setError] = useState('')
  const [foreignPin, setForeignPin] = useState(false)
  function field(key: keyof BookingAddress, value: string) {
    setDraft(current => ({ ...current, [key]: value }))
    setError('')
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    event.stopPropagation()
    if (savingRef.current) return
    if (draft.latitude === null || draft.longitude === null || foreignPin) {
      setError('Choose a customer address pin in India.')
      return
    }
    savingRef.current = true
    setSaving(true)
    setError('')
    try {
      const saved = await saveBookingAddress(branchId, customer.id, draft)
      onSaved(saved)
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not save this address.')
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }
  return <Dialog title={address ? 'Edit customer address' : 'Add customer address'} className="crm-branch-popup crm-booking-address-dialog"
    onClose={() => { if (!savingRef.current) onClose() }}>
    <form className="crm-form" onSubmit={event => void submit(event)}>
      <BranchLocationPicker customerAddress latitude={draft.latitude ?? undefined} longitude={draft.longitude ?? undefined}
        address={draft.street} serviceRadiusKm={0}
        onCoordinatesChange={(latitude, longitude) => {
          setForeignPin(false)
          setDraft(current => ({ ...current, latitude, longitude, locality: '', city: '', state: '', pincode: '' }))
        }}
        onAddressChange={street => field('street', street.slice(0, 300))}
        onAddressPartsChange={parts => {
          setForeignPin(!!parts.country && parts.country !== 'IN')
          setDraft(current => ({
            ...current, locality: parts.locality || current.locality,
            city: parts.city || current.city, state: parts.state || current.state,
            pincode: parts.postcode || current.pincode,
          }))
        }} />
      <div className="crm-form-grid">
        <label>Label<input required maxLength={40} value={draft.label} onChange={event => field('label', event.target.value)} /></label>
        <label>Recipient<input required minLength={2} maxLength={80} value={draft.recipient} onChange={event => field('recipient', event.target.value)} /></label>
        <label>Recipient mobile<input required type="tel" maxLength={16} value={draft.phone} onChange={event => field('phone', event.target.value)} /></label>
        <label>Locality<input required maxLength={80} value={draft.locality} onChange={event => field('locality', event.target.value)} /></label>
        <label>City<input required maxLength={80} value={draft.city} onChange={event => field('city', event.target.value)} /></label>
        <label>State<input required maxLength={80} value={draft.state} onChange={event => field('state', event.target.value)} /></label>
        <label>Postcode<input required inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} value={draft.pincode} onChange={event => field('pincode', event.target.value)} /></label>
        <label>Landmark (optional)<input maxLength={100} value={draft.landmark} onChange={event => field('landmark', event.target.value)} /></label>
      </div>
      <label>Street / building<textarea required minLength={8} maxLength={300} value={draft.street} onChange={event => field('street', event.target.value)} /></label>
      {error && <p className="crm-error" role="alert">{error}</p>}
      <div className="crm-dialog-actions"><button type="button" className="crm-button crm-button-light" disabled={saving} onClick={onClose}>Cancel</button><button type="submit" className="crm-button" disabled={saving}>{saving ? 'Saving…' : 'Save address'}</button></div>
    </form>
  </Dialog>
}
