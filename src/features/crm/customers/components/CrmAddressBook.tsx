import { CrmSkeleton } from '@/features/crm/components/CrmPrimitives'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { Dialog } from '@/features/crm/components/CrmDialog'
import { useCrmAccess } from '../../access/CrmAccessContext'
import { useCrmOperations } from '../../operations/context/CrmOperationsProvider'
import { CrmBookingAddressDialog } from '../../orders/components/CrmBookingAddressDialog'
import { readBookingAddresses, type BookingAddress } from '../../orders/data/crmBookingRepository'
import { addressText, legacyAddress, type CrmAddress } from '../data/serviceAreas'
import '../../styles/crm-operations-cards.css'

export function CrmAddressBook({ customerId, branchId }: { customerId: string; branchId?: string }) {
  const admin = useAdmin(), operations = useCrmOperations(), access = useCrmAccess()
  const customer = admin.state.customers.find(row => row.id === customerId)
  const selectedBranchId = branchId ?? customer?.branchId ?? ''
  const [remoteRows, setRemoteRows] = useState<BookingAddress[]>([])
  const [remoteLoaded, setRemoteLoaded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [edit, setEdit] = useState<BookingAddress | null | undefined>(undefined)
  const [error, setError] = useState('')
  const [showAll, setShowAll] = useState(false)
  const book = operations.addresses(customerId)

  useEffect(() => {
    let live = true
    if (!customer?.remote || !selectedBranchId) {
      setRemoteLoaded(false)
      setRemoteRows([])
      return () => { live = false }
    }
    setRemoteLoaded(false)
    setRemoteRows([])
    setLoading(true)
    void readBookingAddresses(selectedBranchId, customer.id).then(addresses => {
      if (live) {
        setRemoteRows(addresses)
        setRemoteLoaded(true)
        setError('')
      }
    }).catch(problem => {
      if (live) setError(problem instanceof Error ? problem.message : 'Could not load saved addresses.')
    }).finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [customer?.id, customer?.remote, selectedBranchId])

  if (!customer) return null
  const currentCustomer = customer
  const remote = customer.remote === true
  const canEdit = !!selectedBranchId && customer.status === 'Active' && access.can('customers', 'manage', selectedBranchId)
  const fallbackRows: BookingAddress[] = (customer.addresses?.length ? customer.addresses : customer.address ? [legacyAddress(customer)] : [])
    .map(address => ({ ...address, state: '', latitude: null, longitude: null, isDefault: 'isDefault' in address && address.isDefault === true }))
  const addresses = remote ? (remoteLoaded ? remoteRows : fallbackRows) : book.rows.map(address => ({ ...address, state: '', latitude: null, longitude: null, isDefault: address.id === book.defaultId }))
  const defaultId = remote ? addresses.find(address => address.isDefault)?.id ?? '' : book.defaultId
  const rows = [...addresses].sort((a, b) => Number(b.id === defaultId) - Number(a.id === defaultId))

  function saveLocalAddress(address: CrmAddress, makeDefault: boolean) {
    const problem = operations.saveAddress(currentCustomer.id, address, makeDefault)
    if (problem) setError(problem)
    else setEdit(undefined)
  }

  return <div className="crm-address-book">
    <div className="crm-ops-toolbar">
      <strong>Saved addresses <small>({rows.length})</small></strong>
      {canEdit && <button type="button" className="crm-text-button" disabled={remote && !remoteLoaded} onClick={() => setEdit(null)}>+ Add address</button>}
    </div>
    {loading && !remoteLoaded && <CrmSkeleton variant="cards" rows={2} />}
    {!loading && (!remote || remoteLoaded) && !rows.length && <p className="crm-ops-muted">No saved addresses are on file.</p>}
    <div className="crm-address-cards">
      {(showAll ? rows : rows.slice(0, 2)).map(address => <article key={address.id}>
        <div className="crm-ops-toolbar">
          <strong>{address.label}</strong>
          {address.id === defaultId && <small className="crm-ops-default">Default</small>}
        </div>
        <p>{address.recipient} · {address.phone}</p>
        <p>{addressText(address)}</p>
        {canEdit && <details>
          <summary>Address options</summary>
          <div className="crm-operation-actions">
            {remote
              ? <button type="button" disabled={!remoteLoaded} onClick={() => setEdit(address)}>Edit</button>
              : <button type="button" onClick={() => saveLocalAddress(address, address.id === defaultId)}>Edit</button>}
          </div>
        </details>}
      </article>)}
    </div>
    {rows.length > 2 && <button type="button" className="crm-text-button" onClick={() => setShowAll(value => !value)}>{showAll ? 'Show fewer' : `Show all ${rows.length} addresses`}</button>}
    {error && <p className="crm-error" role="alert">{error}</p>}
    {edit !== undefined && (remote
      ? selectedBranchId && <CrmBookingAddressDialog key={edit?.id ?? 'new'} branchId={selectedBranchId} customer={customer} address={edit} onClose={() => setEdit(undefined)} onSaved={address => {
          setRemoteRows(current => {
            const next = current.some(row => row.id === address.id) ? current.map(row => row.id === address.id ? address : row) : [...current, address]
            return address.isDefault ? next.map(row => ({ ...row, isDefault: row.id === address.id })) : next
          })
          setRemoteLoaded(true)
          setError('')
          setEdit(undefined)
          void admin.refreshOrders({ silent: true })
        }} />
      : <LocalAddressForm key={edit?.id ?? 'new'} address={edit ?? { id: `CRM-ADDR-${Date.now()}`, label: 'Home', recipient: customer.name, phone: customer.phone, street: '', locality: '', city: admin.state.branches.find(branch => branch.id === selectedBranchId)?.city ?? '', pincode: '', landmark: '' }} isDefault={edit ? edit.id === book.defaultId : !book.rows.length} onClose={() => setEdit(undefined)} onSave={saveLocalAddress} />)}
  </div>
}

function LocalAddressForm({ address, isDefault, onClose, onSave }: { address: CrmAddress; isDefault: boolean; onClose: () => void; onSave: (address: CrmAddress, makeDefault: boolean) => void }) {
  const [draft, setDraft] = useState(address), [makeDefault, setMakeDefault] = useState(isDefault)
  const update = (key: keyof CrmAddress, value: string) => setDraft(current => ({ ...current, [key]: value }))
  return createPortal(<Dialog title="Customer address" className="crm-dialog" onClose={onClose}>
    <form className="crm-form" onSubmit={event => { event.preventDefault(); event.stopPropagation(); onSave(draft, makeDefault) }}>
      <div className="crm-form-grid">
        <label>Label<input required maxLength={40} value={draft.label} onChange={event => update('label', event.target.value)} /></label>
        <label>Recipient<input required maxLength={80} value={draft.recipient} onChange={event => update('recipient', event.target.value)} /></label>
        <label>Recipient mobile<input required type="tel" maxLength={15} value={draft.phone} onChange={event => update('phone', event.target.value)} /></label>
        <label>Locality<input required maxLength={80} value={draft.locality} onChange={event => update('locality', event.target.value)} /></label>
        <label>City<input required maxLength={80} value={draft.city} onChange={event => update('city', event.target.value)} /></label>
        <label>Postcode<input required inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} value={draft.pincode} onChange={event => update('pincode', event.target.value)} /></label>
      </div>
      <label>Street / building<textarea required minLength={8} maxLength={180} value={draft.street} onChange={event => update('street', event.target.value)} /></label>
      <label>Landmark (optional)<input maxLength={100} value={draft.landmark} onChange={event => update('landmark', event.target.value)} /></label>
      <label className="crm-check-row"><input type="checkbox" checked={makeDefault} disabled={isDefault} onChange={event => setMakeDefault(event.target.checked)} /><span>Default address for future orders</span></label>
      <div className="crm-dialog-actions"><button type="button" className="crm-button crm-button-light" onClick={onClose}>Cancel</button><button type="submit" className="crm-button">Save address</button></div>
    </form>
  </Dialog>, document.body)
}
