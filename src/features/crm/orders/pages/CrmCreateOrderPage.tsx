import { addressText } from '../../customers/data/serviceAreas'
import { bookingWindows } from '../../delivery/CrmRiderProvider'
import { useCrmAccess } from '../../access/CrmAccessContext'
import { loadServices } from '@/features/catalogue/data/servicesRepository'
import { readWorkspaceCustomers } from '@/features/customers/data/customersRepository'
import { LinkVerifiedCustomer } from '@/features/customers/components/LinkVerifiedCustomer'
import { bookingAttemptKey, bookingRequest, createBooking, quoteBooking, readAvailableBookingSlots, readBookingAddresses, type BookingQuote, type BookingAddress, type CrmBookingSlot } from '../data/crmBookingRepository'
import '../../delivery/crm-rider-status.css'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import type { AdminCustomer, CatalogueItem, NewOrderInput } from '@/types/admin'
import { dayKey, shiftDay, money } from '@/utils/date'
import { useCrm } from '../../context/CrmContext'
import { CrmPanel } from '../../components/CrmPrimitives'
import { CrmBookingAddressDialog } from '../components/CrmBookingAddressDialog'

function parseIstTimestamp(value: string) {
  return new Date(/(?:Z|[+-]\d{2}:?\d{2})$/.test(value) ? value : `${value}+05:30`)
}

function istSlotParts(startsAt: string) {
  const value = parseIstTimestamp(startsAt)
  if (Number.isNaN(value.getTime())) return { date: '', time: '' }
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(value)
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value ?? ''
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` }
}

export function CrmCreateOrderPage() {
  const admin = useAdmin(), crm = useCrm(), access = useCrmAccess(), navigate = useNavigate(), [params] = useSearchParams()
  const branches = admin.state.branches.filter(branch => branch.status === 'Active' && access.can('orders', 'manage', branch.id) && access.can('customers', 'view', branch.id))
  const [customers, setCustomers] = useState<AdminCustomer[]>([]), [customersLoading, setCustomersLoading] = useState(true)
  const [services, setServices] = useState<CatalogueItem[]>([])
  const [saving, setSaving] = useState(false), pending = useRef(false)
  const [pricing, setPricing] = useState<{ key: string; quote?: BookingQuote; error?: string }>()
  const [quoteRevision, setQuoteRevision] = useState(0)
  const [attempt, setAttempt] = useState<{ input: string; key: string; pending: boolean }>()
  const [query, setQuery] = useState(''), [error, setError] = useState(''), [customerPickerOpen, setCustomerPickerOpen] = useState(false)
  const customerPickerRef = useRef<HTMLDivElement>(null)
  const [bookingDate, setBookingDate] = useState(''), [bookingTime, setBookingTime] = useState('')
  const [bookingSlots, setBookingSlots] = useState<CrmBookingSlot[]>([]), [bookingSlotsLoading, setBookingSlotsLoading] = useState(false)
  const bookingWindow = bookingTime ? bookingWindows[bookingTime < '12:00' ? 0 : bookingTime < '16:00' ? 1 : 2]! : ''
  const [draft, setDraft] = useState<NewOrderInput>(() => ({
    branchId: '', customerId: '', lines: [], discountType: 'fixed', discountValue: 0,
    discountReason: '', extraCharge: 0, dueDate: shiftDay(dayKey(), 2),
    mode: 'Pickup & delivery', address: '', notes: '', bagCount: 1,
  }))
  const initialised = useRef(false)
  const [addressId, setAddressId] = useState('')
  const [addressBook, setAddressBook] = useState<{ key: string; addresses: BookingAddress[] }>()
  const [addressRefresh, setAddressRefresh] = useState(0)
  const addressRequest = useRef(0)
  const [editing, setEditing] = useState<{ key: string; address: BookingAddress | null }>()
  const [scheduleDropoff, setScheduleDropoff] = useState(false)
  const doorstep = draft.mode === 'Pickup & delivery'
  const hasBooking = doorstep || scheduleDropoff
  const branchCustomers = customers.filter(customer => customer.branchAccounts?.some(account => account.branchId === draft.branchId && account.status === 'Active'))
  const customer = branchCustomers.find(row => row.id === draft.customerId)
  const addressKey = `${draft.branchId}:${customer?.id ?? ''}`
  const addresses = addressBook?.key === addressKey ? addressBook.addresses : []
  const canEditAddress = !!customer && access.can('customers', 'manage', draft.branchId)
  const defaultId = addresses.find(address => address.isDefault)?.id ?? ''
  const selectedAddress = addresses.find(address => address.id === addressId)
    ?? addresses.find(address => address.id === defaultId)
    ?? addresses[0]
  const processingBranch = branches.find(branch => branch.id === draft.branchId)
  const addressProblem = doorstep && !selectedAddress ? 'Choose a customer and saved address.' : null
  const futureBookingSlots = bookingSlots.filter(slot => {
    const timestamp = parseIstTimestamp(slot.starts_at).getTime()
    return Number.isFinite(timestamp) && timestamp > Date.now()
  })
  const slotDates = [...new Set(futureBookingSlots.map(slot => istSlotParts(slot.starts_at).date).filter(Boolean))]
  const slotsForDate = futureBookingSlots.filter(slot => istSlotParts(slot.starts_at).date === bookingDate)
  const selectedSlot = slotsForDate.find(slot => istSlotParts(slot.starts_at).time === bookingTime)
  function bookingValidationMessage() {
    if (!hasBooking) return null
    if (!bookingDate || !bookingTime) return 'Choose an available booking date and time slot (IST).'
    const now = Date.now()
    const slot = bookingSlots.find(candidate => {
      const parts = istSlotParts(candidate.starts_at)
      const timestamp = parseIstTimestamp(candidate.starts_at).getTime()
      return parts.date === bookingDate && parts.time === bookingTime && Number.isFinite(timestamp) && timestamp > now
    })
    if (!slot) {
      return 'Choose an available future booking slot (IST).'
    }
    return null
  }
  const bookingProblem = bookingValidationMessage()
  const appointment = hasBooking && selectedSlot ? `${bookingDate}T${bookingTime}:00+05:30` : null
  const request = useMemo(() => bookingRequest(draft, doorstep ? selectedAddress?.id : undefined), [draft, doorstep, selectedAddress?.id])
  const quoteKey = JSON.stringify([request, appointment, quoteRevision])
  const inputKey = JSON.stringify([access.profile, request, appointment, null])
  const currentAttempt = attempt?.input === inputKey ? attempt : undefined
  const quote = pricing?.key === quoteKey ? pricing.quote : undefined
  const quoteError = pricing?.key === quoteKey ? pricing.error : undefined
  const canQuote = !!processingBranch && !!customer && !!draft.lines.length && !addressProblem &&
    !bookingProblem && (draft.extraCharge <= 0 || draft.notes.trim().length >= 3)

  useEffect(() => {
    if (initialised.current || !branches.length || customersLoading) return
    const linked = params.get('customer') ? customers.find(row => row.id === params.get('customer')) : undefined
    const account = linked?.branchAccounts?.find(item => item.status === 'Active' && branches.some(branch => branch.id === item.branchId))
    initialised.current = true
    setDraft(current => ({ ...current, branchId: account?.branchId ?? branches.find(branch => branch.id === admin.branchId)?.id ?? branches[0]!.id,
      customerId: account ? linked!.id : '', address: account ? linked!.address : '' }))
  }, [admin.branchId, branches, customers, customersLoading, params])

  useEffect(() => {
    let cancelled = false
    void readWorkspaceCustomers('crm').then(rows => {
      if (!cancelled) setCustomers(rows.filter(customer => customer.profileActive))
    }).catch(() => {
      if (!cancelled) setError('Could not load customers for your CRM branches.')
    }).finally(() => { if (!cancelled) setCustomersLoading(false) })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (!customerPickerOpen) return
    const closeWhenOutside = (event: PointerEvent) => {
      const target = event.target
      if (target instanceof Node && !customerPickerRef.current?.contains(target)) setCustomerPickerOpen(false)
    }
    document.addEventListener('pointerdown', closeWhenOutside)
    return () => document.removeEventListener('pointerdown', closeWhenOutside)
  }, [customerPickerOpen])

  useEffect(() => {
    let cancelled = false
    void loadServices().then(result => {
      if (!cancelled) setServices(result.items.filter(item => item.status === 'Active'))
    }).catch(() => { if (!cancelled) setError('Could not load current service pricing.') })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (!customer?.id || !draft.branchId) return
    const request = ++addressRequest.current
    void readBookingAddresses(draft.branchId, customer.id).then(rows => {
      if (request === addressRequest.current) setAddressBook({ key: addressKey, addresses: rows })
    }).catch(problem => {
      if (request === addressRequest.current) setError(problem instanceof Error ? problem.message : 'Could not load saved addresses.')
    })
    return () => { addressRequest.current += 1 }
  }, [customer?.id, draft.branchId, addressKey, addressRefresh])

  useEffect(() => {
    if (!draft.branchId || !hasBooking) {
      setBookingSlots([])
      setBookingDate('')
      setBookingTime('')
      return
    }
    let cancelled = false
    setBookingDate('')
    setBookingTime('')
    setBookingSlotsLoading(true)
    void readAvailableBookingSlots(draft.branchId, doorstep).then(slots => {
      if (cancelled) return
      setBookingSlots(slots)
    }).catch(problem => {
      if (!cancelled) {
        setBookingSlots([])
        setError(problem instanceof Error ? problem.message : 'Could not load available booking slots.')
      }
    }).finally(() => { if (!cancelled) setBookingSlotsLoading(false) })
    return () => { cancelled = true }
  }, [draft.branchId, doorstep, hasBooking])

  useEffect(() => {
    let cancelled = false
    void bookingAttemptKey(access.profile, request, appointment).then(key => {
      if (!cancelled) setAttempt({ input: inputKey, key, pending: sessionStorage.getItem(key) != null })
    }).catch(() => { if (!cancelled) setError('This browser could not prepare a safe booking retry.') })
    return () => { cancelled = true }
  }, [access.profile, request, appointment, inputKey, quoteRevision])

  useEffect(() => {
    if (!canQuote) return
    let cancelled = false
    const timeout = window.setTimeout(() => {
      void quoteBooking(request, appointment).then(value => {
        if (!cancelled) setPricing({ key: quoteKey, quote: value })
      }).catch(problem => {
        if (!cancelled) setPricing({ key: quoteKey, error: problem instanceof Error ? problem.message : 'Could not quote this booking.' })
      })
    }, 300)
    return () => { cancelled = true; window.clearTimeout(timeout) }
  }, [canQuote, quoteKey, request, appointment])

  function update<K extends keyof NewOrderInput>(key: K, value: NewOrderInput[K]) {
    setDraft(current => ({ ...current, [key]: value }))
    setError('')
  }
  function changeBranch(branchId: string) {
    setAddressId(''); setEditing(undefined); setQuery(''); setCustomerPickerOpen(false)
    setDraft(current => ({ ...current, branchId, customerId: '', address: '' }))
    setError('')
  }
  function setLines(lines: NewOrderInput['lines']) {
    const earliest = minimumDue(lines)
    setDraft(current => ({ ...current, lines, dueDate: current.dueDate < earliest ? earliest : current.dueDate }))
    setError('')
  }
  function minimumDue(lines: NewOrderInput['lines']) {
    return shiftDay(dayKey(), Math.max(1, ...lines.map(line => Math.ceil((services.find(service => service.id === line.itemId)?.turnaround ?? 24) / 24))))
  }
  const matchingCustomers = branchCustomers.filter(row => row.id === draft.customerId ||
    `${row.name} ${row.phone} ${row.phoneE164 ?? ''} ${row.email}`.toLowerCase().includes(query.trim().toLowerCase()))
  function selectCustomer(selected: AdminCustomer) {
    setAddressId('')
    setEditing(undefined)
    setQuery('')
    setCustomerPickerOpen(false)
    setDraft(current => ({ ...current, customerId: selected.id, address: selected.address ?? '' }))
    setError('')
  }
  const bill = quote ? { subtotal: (quote.subtotal_paise - Math.round(draft.extraCharge * 100)) / 100, discount: quote.discount_paise / 100,
    total: quote.total_paise / 100, lines: quote.items.filter(line => line.line_type !== 'adjustment').map(line => ({
      itemId: line.position, name: line.description, quantity: line.quantity, unit: line.billing_unit, amount: line.amount_paise / 100,
    })) } : null
  const estimatedLines = draft.lines.flatMap(line => {
    const service = services.find(item => item.id === line.itemId)
    return service ? [{ itemId: line.itemId, name: service.name, quantity: line.quantity, unit: service.unit, amount: service.rate * line.quantity }] : []
  })
  const estimatedSubtotal = estimatedLines.reduce((sum, line) => sum + line.amount, 0)
  const estimatedDiscount = draft.discountType === 'percent'
    ? estimatedSubtotal * draft.discountValue / 100
    : Math.min(estimatedSubtotal, draft.discountValue)
  const estimatedTotal = Math.max(0, estimatedSubtotal - estimatedDiscount + draft.extraCharge)
  const summaryLines = bill?.lines.length ? bill.lines : estimatedLines
  const summarySubtotal = bill?.subtotal ?? estimatedSubtotal
  const summaryDiscount = bill?.discount ?? estimatedDiscount
  const summaryTotal = bill?.total ?? estimatedTotal
  async function submit(event: FormEvent) {
    event.preventDefault()
    const currentBookingProblem = bookingValidationMessage()
    if (currentBookingProblem) {
      setError(currentBookingProblem)
      return
    }
    if (pending.current || !currentAttempt || !customer || (!currentAttempt.pending && !quote)) return
    pending.current = true; setSaving(true); setError('')
    try {
      const result = await createBooking(currentAttempt.key, request, appointment, quote)
      if (!await admin.refreshOrders()) throw new Error('The order was saved. Retry to open it once the order book refreshes.')
      result.clearAttempt()
      admin.setBranchId(draft.branchId); crm.setDate(dayKey()); crm.setSearch('')
      navigate(`/crm/orders/${encodeURIComponent(result.reference)}`)
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Could not create the booking.')
      setQuoteRevision(value => value + 1)
    } finally {
      pending.current = false; setSaving(false)
    }
  }
  return <>
    <div className="crm-record-header"><div><Link className="crm-back-link" to="/crm/orders">← Order book</Link></div></div>
    <form onSubmit={submit} className="crm-create-layout">
      <div className="crm-create-panels">
        <CrmPanel title="Customer & handover" subtitle="Select a customer registered in the processing branch.">
          <div className="crm-form">
            <div className="crm-form-grid">
              <div ref={customerPickerRef} className="crm-customer-picker"><label htmlFor="crm-customer-search">Customer</label>
                <input id="crm-customer-search" required type="search" role="combobox" aria-expanded={customerPickerOpen} value={customer ? customer.name + ' · ' + customer.phone : query} onFocus={event => { setCustomerPickerOpen(true); if (customer) event.currentTarget.select() }} onBlur={() => window.setTimeout(() => { if (!customerPickerRef.current?.matches(':focus-within')) setCustomerPickerOpen(false) }, 180)} onChange={event => { setQuery(event.target.value); setCustomerPickerOpen(true); if (draft.customerId) setDraft(current => ({ ...current, customerId: '', address: '' })); setAddressId('') }} placeholder="Search name, mobile or email" />
                {customerPickerOpen && <span className="crm-customer-options" role="listbox">{matchingCustomers.length ? matchingCustomers.slice(0, 8).map(row => <button type="button" key={row.id} role="option" onMouseDown={event => event.preventDefault()} onClick={event => { event.preventDefault(); selectCustomer(row) }}><strong>{row.name}</strong><small>{row.phone}{row.email ? ' · ' + row.email : ''}</small></button>) : <small>No active customer in this branch.</small>}</span>}
              </div>
              {draft.branchId && access.can('customers', 'manage', draft.branchId) && <div style={{ gridColumn: '1 / -1' }}>
                <LinkVerifiedCustomer key={draft.branchId} branches={processingBranch ? [processingBranch] : []} onLinked={async id => {
                  const rows = await readWorkspaceCustomers('crm')
                  setCustomers(rows.filter(row => row.profileActive))
                  const linked = rows.find(row => row.id === id)
                  if (linked) selectCustomer(linked)
                  await admin.refreshOrders({ silent: true })
                }} />
              </div>}
              <label>Processing branch<select required value={draft.branchId} onChange={event => changeBranch(event.target.value)}><option value="">Select a branch</option>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
              <label>Handover mode<select value={draft.mode} onChange={event => update('mode', event.target.value as NewOrderInput['mode'])}><option>Pickup & delivery</option><option>Branch drop-off</option></select></label>
            </div>
            {draft.mode === 'Pickup & delivery' ? <><label>Pickup / delivery address<select required value={selectedAddress?.id ?? ''} onChange={event => setAddressId(event.target.value)}><option value="">Select saved address</option>{addresses.map(address => <option key={address.id} value={address.id}>{address.label}{defaultId === address.id ? ' · Default' : ''} · {address.locality || address.city || 'Needs details'}</option>)}</select></label>{selectedAddress && <div className="crm-booking-slot"><strong>{selectedAddress.recipient} · {selectedAddress.phone}</strong><small>{addressText(selectedAddress)}</small><span className={'crm-ops-status ' + (quote ? 'is-paid' : 'is-pending')}>{quote ? 'Within branch service area' : quoteError ?? 'Coverage checked with the booking quote'}</span></div>}<small className="crm-ops-muted">{processingBranch?.name} coverage is checked using the selected saved address.</small></> : <label>Customer address for record<textarea required minLength={8} maxLength={300} value={draft.address} onChange={event => update('address', event.target.value)} /></label>}
            {canEditAddress && <div className="crm-operation-actions"><button type="button" onClick={() => setEditing({ key: addressKey, address: null })}>Add Address</button>{selectedAddress && <button type="button" onClick={() => setEditing({ key: addressKey, address: selectedAddress })}>Edit Address</button>}</div>}
            {draft.mode === 'Branch drop-off' && <p className="crm-callout">Drop-off at: {admin.state.branches.find(branch => branch.id === draft.branchId)?.address}</p>}
            <Link className="crm-text-button" to="/crm/customers">Open customer directory</Link>
          </div>
        </CrmPanel>
        <CrmPanel title="02 / The right care, item by item" subtitle="Weight is entered in 0.1 kg increments; piece and item services use whole quantities.">
          <div className="crm-form">{hasBooking && <div className="crm-form-grid"><label>{draft.mode === 'Branch drop-off' ? 'Customer drop-off date' : 'Customer pickup date'}<input type="date" required disabled={bookingSlotsLoading || !slotDates.length} min={slotDates[0]} max={slotDates[slotDates.length - 1]} value={bookingDate} onChange={event => { setBookingDate(event.target.value); setBookingTime(''); if (event.target.value > draft.dueDate) update('dueDate', event.target.value) }} /></label><label>Customer booking time (IST)<select required disabled={bookingSlotsLoading || !bookingDate || !slotsForDate.length} value={bookingTime} onChange={event => setBookingTime(event.target.value)}><option value="" disabled>{bookingSlotsLoading ? 'Loading times…' : bookingDate ? 'Choose an available time slot' : 'Choose a date first'}</option>{slotsForDate.map(slot => { const start = istSlotParts(slot.starts_at); const end = istSlotParts(slot.ends_at); return <option key={slot.id} value={start.time} disabled={parseIstTimestamp(slot.starts_at).getTime() <= Date.now()}>{start.time}–{end.time}</option> })}</select></label></div>}<div className="crm-service-picker">{services.map(service => { const line = draft.lines.find(row => row.itemId === service.id); return <label key={service.id} className={line ? 'is-selected' : ''}><input type="checkbox" checked={!!line} onChange={event => setLines(event.target.checked ? [...draft.lines, { itemId: service.id, quantity: service.minimum }] : draft.lines.filter(row => row.itemId !== service.id))} /><span><strong>{service.name}</strong><small>{money(service.rate)} / {service.unit} · {service.turnaround}h turnaround</small></span></label> })}</div>{draft.lines.map(line => { const service = services.find(item => item.id === line.itemId)!; return <div className="crm-line-editor" key={line.itemId}><div><strong>{service.name}</strong><small>Minimum {service.minimum} {service.unit}</small></div><label><span className="sr-only">{service.name} quantity in {service.unit}</span><input type="number" required min={service.minimum} max={service.unit === 'kg' ? 1000 : 100} step={service.unit === 'kg' ? '0.1' : '1'} value={line.quantity} onChange={event => setLines(draft.lines.map(row => row.itemId === line.itemId ? { ...row, quantity: Number(event.target.value) } : row))} /></label><span>{service.unit}</span><strong>{money(service.rate * line.quantity)}</strong></div> })}</div>
        </CrmPanel>
        <CrmPanel title="Booking & charges">
          <div className="crm-form">{draft.mode === 'Branch drop-off' && <label className="crm-check-row"><input type="checkbox" checked={scheduleDropoff} onChange={event => setScheduleDropoff(event.target.checked)} /><span>Add a future drop-off appointment (optional)</span></label>}
            <div className="crm-form-grid">
              <label>Due date<input type="date" required min={minimumDue(draft.lines)} max={shiftDay(dayKey(), 30)} value={draft.dueDate} onChange={event => update('dueDate', event.target.value)} /></label><label>Bag count<input type="number" required min={1} max={20} step={1} value={draft.bagCount} onChange={event => update('bagCount', Number(event.target.value))} /></label><label>Discount type<select value={draft.discountType} onChange={event => update('discountType', event.target.value as NewOrderInput['discountType'])}><option value="fixed">Fixed amount (INR)</option><option value="percent">Percentage (%)</option></select></label><label>Discount value<input type="number" required min={0} max={draft.discountType === 'percent' ? 100 : undefined} step="0.01" value={draft.discountValue} onChange={event => update('discountValue', Number(event.target.value))} /></label>
            </div>{draft.discountValue > 0 && <label>Discount reason<input required minLength={3} maxLength={150} value={draft.discountReason} onChange={event => update('discountReason', event.target.value)} /></label>}<label>Extra charges (INR)<input type="number" required min={0} max={10000} step="0.01" value={draft.extraCharge} onChange={event => update('extraCharge', Number(event.target.value))} /></label><label>{draft.extraCharge > 0 ? 'Order notes and extra-charge reason' : 'Order notes'}<textarea required={draft.extraCharge > 0} minLength={draft.extraCharge > 0 ? 3 : undefined} maxLength={500} value={draft.notes} onChange={event => update('notes', event.target.value)} /></label>
          </div>
        </CrmPanel>
      </div>
      <aside className="crm-price-summary" style={{ display: 'flex', flexDirection: 'column', maxHeight: 'calc(100svh - 140px)' }}><span className="crm-eyebrow">A CLEAR PRICE, FROM THE START</span><h3>Your order summary</h3><div style={{ minHeight: 0, overflowY: 'auto', flex: 1 }}>{hasBooking && <div className="crm-booking-slot"><small>Customer booking · IST</small><strong>{bookingDate && bookingTime ? `${bookingDate} · ${bookingTime}` : 'Choose a date and time slot'}</strong><small>{bookingWindow}</small></div>}{summaryLines.length ? summaryLines.map(line => <div className="crm-price-line" key={line.itemId}><span>{line.name}<small>{line.quantity} {line.unit}</small></span><strong>{money(line.amount)}</strong></div>) : <p>Select a service to see its estimated price.</p>}<dl><div><dt>{bill ? 'Subtotal' : 'Estimated subtotal'}</dt><dd>{money(summarySubtotal)}</dd></div><div><dt>Discount</dt><dd>−{money(summaryDiscount)}</dd></div><div><dt>Extra charges</dt><dd>{money(draft.extraCharge)}</dd></div>{!!quote?.tax_paise && <div><dt>Tax</dt><dd>{money(quote.tax_paise / 100)}</dd></div>}<div className="crm-price-total"><dt>{bill ? 'Total' : 'Estimated total'}</dt><dd>{money(summaryTotal)}</dd></div></dl><p>{bill ? 'Authoritative Supabase pricing and contact details are captured on creation.' : 'Estimated from selected services and quantities. Select a valid slot for the authoritative Supabase quote.'}</p>{(error || quoteError) && <p className="crm-error" role="alert">{error || quoteError}</p>}</div><div style={{ position: 'sticky', bottom: 0, paddingTop: 14, marginTop: 14, borderTop: '1px solid #e9eff5', background: '#fff' }}><button type="submit" className="crm-button" style={{ width: '100%' }} disabled={saving || !currentAttempt || (!currentAttempt.pending && !quote)}>{saving ? 'Saving…' : 'Create order'}</button><Link className="crm-text-button" style={{ justifyContent: 'center', width: '100%' }} to="/crm/orders">Cancel and return</Link></div></aside>
    </form>
    {editing?.key === addressKey && customer && canEditAddress && <CrmBookingAddressDialog branchId={draft.branchId} customer={customer} address={editing.address} onClose={() => setEditing(undefined)} onSaved={saved => { addressRequest.current += 1; setAddressRefresh(value => value + 1); setAddressBook(current => { const rows = current?.key === addressKey ? current.addresses : []; return { key: addressKey, addresses: [...rows.filter(address => address.id !== saved.id), saved] } }); setAddressId(saved.id); setDraft(current => ({ ...current, address: addressText(saved) })); setQuoteRevision(value => value + 1); setError(''); setEditing(undefined) }} />}
  </>
}
