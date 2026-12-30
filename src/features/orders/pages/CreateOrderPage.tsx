import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { NewOrderInput } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { LinkVerifiedCustomer } from '@/features/customers/components/LinkVerifiedCustomer'
import { Panel, Field, Badge } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { dayKey, shiftDay, money } from '@/utils/date'
import { priceOrder } from '../utils/orderPricing'
import {
  adminBookingAttemptKey,
  buildAdminBookingRequest,
  clearAdminBookingAttempt,
  placeAdminBooking,
  quoteAdminBooking,
  readAdminBookingSlots,
  type AdminBookingQuote,
  type AdminBookingSlot,
} from '../data/adminBookingRepository'
import './create-order.css'

function istDate(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : dayKey(date)
}

function istTime(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(date)
}

export function CreateOrderPage() {
  const admin = useAdmin(), navigate = useNavigate()
  const activeItems = admin.state.catalogue.filter(row => row.status === 'Active')
  const activeBranches = admin.state.branches.filter(row => row.status === 'Active')
  const initialBranch = activeBranches.find(row => row.id === admin.branchId)?.id ?? activeBranches[0]?.id ?? ''
  const initialCustomer = admin.state.customers.find(row => row.status === 'Active' && row.profileActive !== false &&
    (row.branchAccounts?.some(account => account.branchId === initialBranch && account.status === 'Active') || (!row.remote && row.branchId === initialBranch)))
  const [draft, setDraft] = useState<NewOrderInput>(() => ({
    branchId: initialBranch,
    customerId: initialCustomer?.id ?? '',
    lines: activeItems[0] ? [{ itemId: activeItems[0].id, quantity: activeItems[0].minimum }] : [],
    discountType: 'fixed', discountValue: 0, discountReason: '', extraCharge: 0,
    dueDate: shiftDay(dayKey(), Math.max(1, Math.ceil((activeItems[0]?.turnaround ?? 24) / 24))),
    mode: 'Pickup & delivery', address: initialCustomer?.address ?? '', notes: '', bagCount: 1,
  }))
  const [addressId, setAddressId] = useState('')
  const [bookingDate, setBookingDate] = useState('')
  const [slotId, setSlotId] = useState('')
  const [slots, setSlots] = useState<AdminBookingSlot[]>([])
  const [slotsLoading, setSlotsLoading] = useState(false)
  const [slotsError, setSlotsError] = useState('')
  const [slotsRevision, setSlotsRevision] = useState(0)
  const [quoteState, setQuoteState] = useState<{ key: string; quote?: AdminBookingQuote; error?: string; loading?: boolean }>()
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const branchCustomers = admin.state.customers.filter(customer =>
    customer.profileActive !== false && customer.status === 'Active' &&
    (customer.branchAccounts?.some(account => account.branchId === draft.branchId && account.status === 'Active') ||
      (!customer.remote && customer.branchId === draft.branchId)),
  )
  const customer = branchCustomers.find(row => row.id === draft.customerId)
  const addresses = customer?.addresses ?? []
  const selectedAddress = addresses.find(row => row.id === addressId) ?? addresses.find(row => row.isDefault) ?? addresses[0]
  const doorstep = draft.mode === 'Pickup & delivery'
  const futureSlots = slots.filter(slot => new Date(slot.starts_at).getTime() > Date.now() && new Date(slot.cutoff_at).getTime() > Date.now())
  const slotDates = [...new Set(futureSlots.map(slot => istDate(slot.starts_at)).filter(Boolean))]
  const slotsForDate = futureSlots.filter(slot => istDate(slot.starts_at) === bookingDate)
  const selectedSlot = futureSlots.find(slot => slot.id === slotId)

  const requested = useMemo(() => selectedSlot && (!doorstep || selectedAddress)
    ? buildAdminBookingRequest(draft, doorstep ? selectedAddress?.id : undefined, selectedSlot.id)
    : null, [draft, doorstep, selectedAddress?.id, selectedSlot?.id])
  const quoteKey = requested ? JSON.stringify(requested) : ''
  const quote = quoteState?.key === quoteKey ? quoteState.quote : undefined
  const quoteError = quoteState?.key === quoteKey ? quoteState.error : undefined
  const quoteLoading = quoteState?.key === quoteKey && quoteState.loading === true
  const estimate = priceOrder(draft, admin.state.catalogue)

  const maxTurnaroundHours = Math.max(24, ...draft.lines.map(line => activeItems.find(item => item.id === line.itemId)?.turnaround ?? 24))
  const minimumReadyDate = shiftDay(selectedSlot ? istDate(selectedSlot.ends_at) : dayKey(), Math.max(1, Math.ceil(maxTurnaroundHours / 24)))

  useEffect(() => {
    if (!draft.lines.length && activeItems.length) {
      setDraft(current => current.lines.length ? current : { ...current, lines: [{ itemId: activeItems[0]!.id, quantity: activeItems[0]!.minimum }] })
    }
  }, [activeItems, draft.lines.length])

  useEffect(() => {
    if (draft.dueDate < minimumReadyDate) setDraft(current => current.dueDate < minimumReadyDate ? { ...current, dueDate: minimumReadyDate } : current)
  }, [draft.dueDate, minimumReadyDate])

  useEffect(() => {
    if (!draft.branchId) {
      setSlots([]); setSlotId(''); setBookingDate(''); setSlotsError('')
      return
    }
    let current = true
    setSlotsLoading(true); setSlotsError(''); setSlots([]); setSlotId(''); setBookingDate('')
    void readAdminBookingSlots(draft.branchId, draft.mode).then(rows => {
      if (!current) return
      setSlots(rows)
      if (rows[0]) {
        setBookingDate(istDate(rows[0].starts_at))
        setSlotId(rows[0].id)
      }
    }).catch(problem => {
      if (current) setSlotsError(problem instanceof Error ? problem.message : 'Could not load this branch’s future booking slots.')
    }).finally(() => { if (current) setSlotsLoading(false) })
    return () => { current = false }
  }, [draft.branchId, draft.mode, slotsRevision])

  useEffect(() => {
    if (!requested || draft.lines.length === 0 || (doorstep && !selectedAddress) ||
      (draft.discountValue > 0 && draft.discountReason.trim().length < 3) ||
      (draft.extraCharge > 0 && draft.notes.trim().length < 3)) {
      setQuoteState(undefined)
      return
    }
    let current = true
    const key = quoteKey
    setQuoteState({ key, loading: true })
    const timer = window.setTimeout(() => {
      void quoteAdminBooking(requested).then(value => {
        if (current) setQuoteState({ key, quote: value })
      }).catch(problem => {
        if (current) setQuoteState({ key, error: problem instanceof Error ? problem.message : 'Could not calculate the current branch price.' })
      })
    }, 250)
    return () => { current = false; window.clearTimeout(timer) }
  }, [requested, quoteKey, draft.lines.length, draft.discountValue, draft.discountReason, draft.extraCharge, draft.notes, doorstep, selectedAddress])

  function update<K extends keyof NewOrderInput>(key: K, value: NewOrderInput[K]) {
    setDraft(previous => ({ ...previous, [key]: value }))
    setError('')
  }

  function changeBranch(branchId: string) {
    setDraft(previous => ({ ...previous, branchId, customerId: '', address: '' }))
    setAddressId(''); setError('')
  }

  function selectCustomer(customerId: string) {
    const selected = branchCustomers.find(row => row.id === customerId)
    const defaultAddress = selected?.addresses?.find(row => row.isDefault) ?? selected?.addresses?.[0]
    setDraft(previous => ({ ...previous, customerId, address: selected?.address ?? '' }))
    setAddressId(defaultAddress?.id ?? ''); setError('')
  }

  function setLines(lines: NewOrderInput['lines']) {
    setDraft(previous => ({ ...previous, lines }))
    setError('')
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving) return
    if (!requested || !selectedSlot || !quote) {
      setError(quoteError || 'Choose a valid branch appointment and wait for the current Supabase quote.')
      return
    }
    if (doorstep && !selectedAddress) {
      setError('Choose an active saved customer address for pickup and delivery.')
      return
    }
    if (!draft.lines.length || draft.lines.some(line => !Number.isFinite(line.quantity) || line.quantity <= 0)) {
      setError('Add at least one service with a valid quantity.')
      return
    }
    if (draft.discountValue > 0 && draft.discountReason.trim().length < 3) {
      setError('Enter a discount reason of at least 3 characters.')
      return
    }
    if (draft.extraCharge > 0 && draft.notes.trim().length < 3) {
      setError('Enter an additional-charge reason of at least 3 characters in order notes.')
      return
    }
    setSaving(true); setError('')
    try {
      const attemptKey = await adminBookingAttemptKey(requested)
      const result = await placeAdminBooking(attemptKey, requested)
      const refreshed = await admin.refreshOrders()
      if (!refreshed) throw new Error('The order was saved. Refresh the order book, then reopen it from the list. Retrying this submission is safe.')
      clearAdminBookingAttempt(attemptKey)
      admin.setBranchId(draft.branchId)
      admin.notify('Order created with the current branch quote.')
      navigate(`/orders/${encodeURIComponent(result.reference)}`)
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'The order could not be saved. Refresh and try again.')
    } finally {
      setSaving(false)
    }
  }

  const total = quote ? Number(quote.total_paise) / 100 : estimate.total
  const subtotal = quote ? Number(quote.subtotal_paise) / 100 : estimate.subtotal
  const discount = quote ? Number(quote.discount_paise) / 100 : estimate.discount

  return (
    <div className="admin-create-order">
      <AdminBackButton to="/orders">Back to orders</AdminBackButton>
      <header className="create-order-heading"><h1>Create order</h1><p>Prices and availability are confirmed by Supabase for the selected branch.</p></header>
      <form onSubmit={event => void submit(event)} className="ops-create-grid">
        <div>
          <Panel title="Customer & branch">
            <div className="ops-form-panel admin-form-grid">
              <Field label="Processing branch">
                <select required value={draft.branchId} onChange={event => changeBranch(event.target.value)}>
                  <option value="">Choose a branch</option>
                  {activeBranches.map(branch => <option key={branch.id} value={branch.id}>{branch.name} · {branch.city}</option>)}
                </select>
              </Field>
              <Field label="Customer">
                <select required value={draft.customerId} onChange={event => selectCustomer(event.target.value)}>
                  <option value="">Choose an active branch customer</option>
                  {branchCustomers.map(row => <option key={row.id} value={row.id}>{row.name} · {row.phone}</option>)}
                </select>
              </Field>
              {draft.branchId && <div className="admin-full-field"><LinkVerifiedCustomer key={draft.branchId} admin branches={activeBranches.filter(branch => branch.id === draft.branchId)} onLinked={async id => {
                await admin.refreshOrders({ silent: true })
                setDraft(current => ({ ...current, customerId: id, address: '' }))
                setAddressId('')
              }} /></div>}
              <Field label="Handover mode">
                <select value={draft.mode} onChange={event => { update('mode', event.target.value as NewOrderInput['mode']); setSlotId('') }}>
                  <option>Pickup &amp; delivery</option>
                  <option>Branch drop-off</option>
                </select>
              </Field>
              <Field label="Number of bags">
                <input type="number" required min={1} max={20} step={1} value={draft.bagCount} onChange={event => update('bagCount', Number(event.target.value))} />
              </Field>
              {doorstep ? <div className="admin-full-field">
                <Field label="Pickup / delivery address">
                  <select required value={selectedAddress?.id ?? ''} onChange={event => setAddressId(event.target.value)}>
                    <option value="">Choose a saved customer address</option>
                    {addresses.map(address => <option key={address.id} value={address.id}>{address.label}{address.isDefault ? ' · Default' : ''} · {[address.locality, address.city].filter(Boolean).join(', ')}</option>)}
                  </select>
                </Field>
                {selectedAddress && <p className="ops-small-note">{[selectedAddress.recipient, selectedAddress.phone, selectedAddress.street, selectedAddress.locality, selectedAddress.city, selectedAddress.state, selectedAddress.pincode].filter(Boolean).join(' · ')}</p>}
              </div> : <p className="admin-full-field ops-small-note">Counter drop-off is scheduled at the selected branch. No delivery address is required.</p>}
            </div>
          </Panel>
          <Panel title="Services" description="Branch price and billing rules are checked in the live quote." action={<Badge>{draft.lines.length} lines</Badge>}>
            <div className="ops-service-lines">
              {draft.lines.map((line, index) => {
                const item = activeItems.find(row => row.id === line.itemId)
                const liveAmount = quote?.items.filter(row => row.catalog_item_id === line.itemId).reduce((sum, row) => sum + Number(row.amount_paise), 0)
                return <div className="ops-service-line" key={`${line.itemId}-${index}`}>
                  <Field label={`Service ${index + 1}`}>
                    <select required value={line.itemId} onChange={event => {
                      const next = activeItems.find(row => row.id === event.target.value)
                      setLines(draft.lines.map((row, position) => position === index ? { itemId: event.target.value, quantity: next?.minimum ?? 1 } : row))
                    }}>
                      <option value="">Choose service</option>
                      {activeItems.map(row => <option key={row.id} value={row.id} disabled={draft.lines.some((other, position) => position !== index && other.itemId === row.id)}>{row.name} · {money(row.rate)}/{row.unit}</option>)}
                    </select>
                  </Field>
                  <Field label={`Quantity (${item?.unit ?? 'units'})`}>
                    <input type="number" required min={item?.minimum ?? 1} max={item?.unit === 'kg' ? 1000 : 100} step={item?.unit === 'kg' ? 0.1 : 1} value={line.quantity} onChange={event => setLines(draft.lines.map((row, position) => position === index ? { ...row, quantity: Number(event.target.value) } : row))} />
                  </Field>
                  <div className="ops-line-total"><small>{quote ? 'Quoted line total' : 'Estimate'}</small><strong>{money(liveAmount !== undefined ? liveAmount / 100 : estimate.lines[index]?.amount ?? 0)}</strong></div>
                  <button type="button" className="admin-icon-button" aria-label={`Remove service ${index + 1}`} disabled={draft.lines.length === 1} onClick={() => setLines(draft.lines.filter((_, position) => position !== index))}><Icon name="close" size={18} /></button>
                </div>
              })}
              {activeItems.length ? <Button variant="secondary" disabled={draft.lines.length >= activeItems.length || draft.lines.length >= 20} onClick={() => {
                const next = activeItems.find(item => !draft.lines.some(line => line.itemId === item.id))
                if (next) setLines([...draft.lines, { itemId: next.id, quantity: next.minimum }])
              }}><Icon name="plus" size={17} />Add service</Button> : <p className="ops-small-note">No active services are available.</p>}
            </div>
          </Panel>
          <Panel title="Appointment, due date & notes" description="Select an active future branch slot. Supabase rechecks its capacity when the order is saved.">
            <div className="ops-form-panel admin-form-grid">
              <Field label="Appointment date (IST)">
                <input type="date" required disabled={slotsLoading || !slotDates.length} min={slotDates[0]} max={slotDates[slotDates.length - 1]} value={bookingDate} onChange={event => {
                  const nextDate = event.target.value
                  const first = futureSlots.find(slot => istDate(slot.starts_at) === nextDate)
                  setBookingDate(nextDate); setSlotId(first?.id ?? '')
                }} />
              </Field>
              <Field label={doorstep ? 'Pickup window (IST)' : 'Drop-off window (IST)'}>
                <select required disabled={slotsLoading || !bookingDate || !slotsForDate.length} value={slotId} onChange={event => setSlotId(event.target.value)}>
                  <option value="">{slotsLoading ? 'Loading branch slots…' : bookingDate ? 'Choose an available window' : 'Choose a date first'}</option>
                  {slotsForDate.map(slot => <option key={slot.id} value={slot.id}>{istTime(slot.starts_at)}–{istTime(slot.ends_at)}</option>)}
                </select>
              </Field>
              <div className="admin-full-field ops-slot-status">
                {slotsError ? <p className="admin-form-error" role="alert">{slotsError}</p> : !slotsLoading && !futureSlots.length ? <p className="admin-callout">No future {doorstep ? 'pickup' : 'drop-off'} slots are configured for this branch.</p> : null}
                <button type="button" className="admin-text-button" disabled={slotsLoading || !draft.branchId} onClick={() => setSlotsRevision(value => value + 1)}>{slotsLoading ? 'Refreshing slots…' : 'Refresh slots'}</button>
              </div>
              <Field label="Ready / due date (IST)">
                <input type="date" required min={minimumReadyDate} max={shiftDay(dayKey(), 30)} value={draft.dueDate} onChange={event => update('dueDate', event.target.value)} />
              </Field>
              <div className="ops-schedule-note"><Icon name="clock" size={18} /><p>Earliest ready date: {minimumReadyDate} · IST</p></div>
              <div className="admin-full-field"><Field label="Order notes (optional; required as a reason when adding charges)"><textarea rows={2} maxLength={500} value={draft.notes} onChange={event => update('notes', event.target.value)} /></Field></div>
            </div>
          </Panel>
        </div>
        <aside className="ops-order-summary">
          <Panel title="Order summary" description={quote ? 'Authoritative Supabase quote · INR' : 'Current estimate · INR'}>
            <div className="ops-form-panel">
              <div className="admin-form-grid">
                <Field label="Discount type"><select value={draft.discountType} onChange={event => update('discountType', event.target.value as NewOrderInput['discountType'])}><option value="fixed">Fixed INR</option><option value="percent">Percentage</option></select></Field>
                <Field label="Discount value"><input type="number" min={0} max={draft.discountType === 'percent' ? 100 : undefined} step="0.01" required value={draft.discountValue} onChange={event => update('discountValue', Number(event.target.value))} /></Field>
              </div>
              {draft.discountValue > 0 && <Field label="Discount reason"><input required minLength={3} maxLength={150} value={draft.discountReason} onChange={event => update('discountReason', event.target.value)} /></Field>}
              <Field label="Additional charge (INR)"><input type="number" min={0} max={10000} step="0.01" required value={draft.extraCharge} onChange={event => update('extraCharge', Number(event.target.value))} /></Field>
              <dl className="ops-totals">
                <div><dt>{draft.extraCharge > 0 && quote ? 'Subtotal, excluding additional charge' : 'Subtotal'}</dt><dd>{money(quote && draft.extraCharge > 0 ? subtotal - draft.extraCharge : subtotal)}</dd></div>
                <div><dt>Discount</dt><dd>−{money(discount)}</dd></div>
                {quote && <div><dt>Tax</dt><dd>{money(Number(quote.tax_paise) / 100)}</dd></div>}
                {draft.extraCharge > 0 && <div><dt>Additional charge</dt><dd>{money(draft.extraCharge)}</dd></div>}
                <div className="ops-grand-total"><dt>{quote ? 'Quoted total' : 'Estimated total'}</dt><dd>{money(total)}</dd></div>
              </dl>
              <p className="ops-small-note">{quote ? 'The saved order uses the checked branch prices, tax, slot and discount rules.' : quoteLoading ? 'Checking current branch prices and appointment capacity…' : 'Select a customer, services and branch appointment for the authoritative Supabase quote.'}</p>
              {quoteError && <p className="admin-form-error" role="alert">{quoteError}</p>}
              {error && <p className="admin-form-error" role="alert">{error}</p>}
              <Button type="submit" className="ops-full-button" disabled={saving || quoteLoading || !quote}>{saving ? 'Creating order…' : 'Create order'}</Button>
              <Link to="/orders" className="admin-text-button">Discard and return</Link>
            </div>
          </Panel>
        </aside>
      </form>
    </div>
  )
}
