import { useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { Dialog } from '@/features/crm/components/CrmDialog'
import { makeId } from '@/utils/date'
import { useCrmAccess } from '../../access/CrmAccessContext'
import { useCrmOperations } from '../../operations/context/CrmOperationsProvider'
import { addressText, coverageError, type CrmAddress } from '../data/serviceAreas'
import '../../styles/crm-operations-cards.css'

export function CrmAddressBook({ customerId, branchId }: { customerId: string; branchId?: string }) {
  const admin = useAdmin(), operations = useCrmOperations(), access = useCrmAccess()
  const [edit, setEdit] = useState<CrmAddress | null>(null), [error, setError] = useState(''), [showAll, setShowAll] = useState(false)
  const book = operations.addresses(customerId), customer = admin.state.customers.find(row => row.id === customerId)
  if (!customer) return null
  const selectedBranch = admin.state.branches.find(row => row.id === (branchId ?? customer.branchId)), canEdit = access.can('customers', 'manage')
  const rows = [...book.rows].sort((a, b) => Number(b.id === book.defaultId) - Number(a.id === book.defaultId))
  return <div className="crm-address-book">
    <div className="crm-ops-toolbar"><strong>Saved addresses <small>({book.rows.length})</small></strong>{canEdit && <button type="button" className="crm-text-button" onClick={() => setEdit({ id: makeId('CRM-ADDR'), label: 'Home', recipient: customer.name, phone: customer.phone, street: '', locality: '', city: selectedBranch?.city ?? '', pincode: '', landmark: '' })}>+ Address</button>}</div>
    <div className="crm-address-cards">{(showAll ? rows : rows.slice(0, 2)).map(address => {
      const problem = coverageError(selectedBranch, address)
      return <article key={address.id}><div className="crm-ops-toolbar"><strong>{address.label}</strong><span className={`crm-ops-status ${problem ? 'is-pending' : 'is-paid'}`}>{problem ? 'Check coverage' : 'Serviceable'}</span>{book.defaultId === address.id && <small className="crm-ops-default">Default</small>}</div><p>{address.recipient} · {address.phone}</p><p>{addressText(address)}</p><details><summary>Address options</summary>{problem && <p className="crm-ops-muted">{problem}</p>}{canEdit && <div className="crm-operation-actions"><button type="button" onClick={() => setEdit(address)}>Edit</button>{book.defaultId !== address.id && <><button type="button" onClick={() => setError(operations.defaultAddress(customerId, address.id) ?? '')}>Make default</button><button type="button" onClick={() => setError(operations.removeAddress(customerId, address.id) ?? '')}>Remove</button></>}</div>}</details></article>
    })}</div>{rows.length > 2 && <button type="button" className="crm-text-button" onClick={() => setShowAll(value => !value)}>{showAll ? 'Show fewer' : `Show all ${rows.length} addresses`}</button>}
    {error && <p className="crm-error" role="alert">{error}</p>}{edit && <AddressForm key={edit.id} address={edit} customerId={customerId} isDefault={book.defaultId === edit.id || !book.rows.length} onClose={() => setEdit(null)} />}
  </div>
}
function AddressForm({ address, customerId, isDefault, onClose }: { address: CrmAddress; customerId: string; isDefault: boolean; onClose: () => void }) {
  const operations = useCrmOperations(), [draft, setDraft] = useState(address), [makeDefault, setMakeDefault] = useState(isDefault), [error, setError] = useState('')
  const update = (key: keyof CrmAddress, value: string) => { setDraft(current => ({ ...current, [key]: value })); setError('') }
  function submit(event: FormEvent) { event.preventDefault(); event.stopPropagation(); const result = operations.saveAddress(customerId, draft, makeDefault); if (result) setError(result); else onClose() }
  return createPortal(<Dialog title="Customer address" className="crm-dialog" onClose={onClose}><form className="crm-form" onSubmit={submit}><div className="crm-form-grid"><label>Label<input required maxLength={40} value={draft.label} onChange={event => update('label', event.target.value)} /></label><label>Recipient<input required maxLength={80} value={draft.recipient} onChange={event => update('recipient', event.target.value)} /></label><label>Recipient mobile<input required type="tel" maxLength={15} value={draft.phone} onChange={event => update('phone', event.target.value)} /></label><label>Locality<input required maxLength={80} value={draft.locality} onChange={event => update('locality', event.target.value)} /></label><label>City<input required maxLength={80} value={draft.city} onChange={event => update('city', event.target.value)} /></label><label>Postcode<input required inputMode="numeric" pattern="[1-9][0-9]{5}" maxLength={6} value={draft.pincode} onChange={event => update('pincode', event.target.value)} /></label></div><label>Street / building<textarea required minLength={8} maxLength={180} value={draft.street} onChange={event => update('street', event.target.value)} /></label><label>Landmark (optional)<input maxLength={100} value={draft.landmark} onChange={event => update('landmark', event.target.value)} /></label><label className="crm-check-row"><input type="checkbox" checked={makeDefault} disabled={isDefault} onChange={event => setMakeDefault(event.target.checked)} /><span>Default address for future orders</span></label><p>Existing orders retain their original delivery address.</p>{error && <p className="crm-error" role="alert">{error}</p>}<div className="crm-dialog-actions"><button type="button" className="crm-button crm-button-light" onClick={onClose}>Cancel</button><button type="submit" className="crm-button">Save address</button></div></form></Dialog>, document.body)
}
