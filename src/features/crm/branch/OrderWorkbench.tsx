import { useState, type FormEvent } from 'react'
import type { AdminOrder } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useCrmAccess } from '../access/CrmAccessContext'
import { useCrmOperations } from '../operations/context/CrmOperationsProvider'
import { useCrmRiders } from '../delivery/CrmRiderProvider'
import { Dialog } from '../components/CrmDialog'
import { dayKey, displayDate, money, shiftDay } from '@/utils/date'
import { branchSlots, closureReason, nextWorkingDate, orderWorkflow, saveOrderWorkflow, useBranchWorkflows } from './store'
import { BranchSupportDialog } from './SupportWorkspace'
import './branch-workflows.css'

export function OrderWorkbench({ order, readOnly = false }: { order: AdminOrder; readOnly?: boolean }) {
  useBranchWorkflows()
  const [open, setOpen] = useState(false), [support, setSupport] = useState(false), workflow = orderWorkflow(order)
  return <><div className="crm-branch-tools"><span>{workflow.source}{workflow.partner && ` · ${workflow.partner}`} · {workflow.assessment ? 'Assessed' : 'Assessment pending'}</span><button type="button" className="crm-text-button" onClick={() => setOpen(true)}>Intake & booking</button><button type="button" className="crm-text-button" onClick={() => setSupport(true)}>Order support</button></div>
    {open && <WorkbenchDialog key={order.id} order={order} readOnly={readOnly} onClose={() => setOpen(false)} />}
    {support && <BranchSupportDialog initialOrderId={order.id} onClose={() => setSupport(false)} />}
  </>
}
function WorkbenchDialog({ order, readOnly, onClose }: { order: AdminOrder; readOnly: boolean; onClose: () => void }) {
  useBranchWorkflows()
  const admin = useAdmin(), access = useCrmAccess(), riders = useCrmRiders(), workflow = orderWorkflow(order)
  const [tab, setTab] = useState('intake'), [promise, setPromise] = useState(workflow.promise), [error, setError] = useState('')
  const canEdit = !readOnly && access.can('orders', 'manage') && access.canBranch(order.branchId) && !['Delivered', 'Cancelled'].includes(order.status)
  const booking = riders.bookings[order.id]
  function confirmPromise(event: FormEvent) {
    event.preventDefault()
    if (!canEdit) return
    if (order.backendId) { setError('This local delivery promise cannot change a Supabase booking.'); return }
    const at = new Date(`${promise}:00+05:30`)
    if (!Number.isFinite(at.getTime()) || at.getTime() <= Date.now() || (booking && promise < `${booking.date}T${booking.time}`)) { setError('Choose a future delivery promise after the customer booking.'); return }
    saveOrderWorkflow(order.id, { ...workflow, promise, history: [...workflow.history, { at: new Date().toISOString(), actor: admin.state.profileName, detail: `Delivery promise confirmed: ${promise.replace('T', ' ')} IST` }] }); setError(''); admin.notify('Branch delivery promise saved.')
  }
  return <Dialog title={`${order.id} · Branch operations`} className="crm-branch-popup" onClose={onClose}><div className="crm-branch-tabs" role="group" aria-label="Order operations">{[['intake', 'Intake'], ['assessment', 'Assessment'], ['booking', 'Booking'], ['history', 'History']].map(([key, label]) => <button type="button" key={key!} aria-pressed={tab === key} onClick={() => { setTab(key!); setError('') }}>{label}</button>)}</div>
    {tab === 'intake' && <form className="crm-form" onSubmit={confirmPromise}><div className="crm-branch-readonly"><dl><div><dt>Source</dt><dd>{workflow.source}</dd></div><div><dt>Originating partner</dt><dd>{workflow.partner || 'Not applicable'}</dd></div><div><dt>Requested booking</dt><dd>{booking ? `${displayDate(booking.date)} · ${booking.time} IST` : 'Not recorded'}</dd></div><div><dt>Branch</dt><dd>{order.snapshot.branch}</dd></div></dl></div><label>Branch-confirmed delivery · IST<input type="datetime-local" required min={`${dayKey()}T00:00`} value={promise} disabled={!canEdit} onChange={event => setPromise(event.target.value)} /></label>{error && <p className="crm-error" role="alert">{error}</p>}<div className="crm-dialog-actions"><button type="button" className="crm-button crm-button-light" onClick={onClose}>Close</button>{canEdit && <button type="submit" className="crm-button">Confirm delivery promise</button>}</div></form>}
    {tab === 'assessment' && <AssessmentForm order={order} canEdit={canEdit} />}
    {tab === 'booking' && <BookingForm order={order} canEdit={canEdit} />}
    {tab === 'history' && <div className="crm-form"><ul className="crm-branch-audit">{workflow.assessment && <li>Assessment confirmed · {money(workflow.assessment.total)}<small>{workflow.assessment.actor} · {displayDate(workflow.assessment.at)}</small></li>}{[...workflow.history].reverse().map((event, i) => <li key={i}>{event.detail}<small>{event.actor} · {displayDate(event.at)}</small></li>)}</ul>{!workflow.history.length && !workflow.assessment && <p className="crm-branch-note">No branch changes recorded.</p>}</div>}
  </Dialog>
}
function AssessmentForm({ order, canEdit }: { order: AdminOrder; canEdit: boolean }) {
  const operations = useCrmOperations(), admin = useAdmin(), saved = orderWorkflow(order).assessment
  const [quantities, setQuantities] = useState(() => order.lines.map(line => line.quantity)), [extra, setExtra] = useState(order.extraCharge), [discount, setDiscount] = useState(order.discount), [reason, setReason] = useState(''), [discrepancy, setDiscrepancy] = useState(''), [error, setError] = useState('')
  const lines = order.lines.map((line, index) => ({ ...line, quantity: quantities[index] ?? 0, amount: Math.round((quantities[index] ?? 0) * line.rate * 100) / 100 })), subtotal = lines.reduce((sum, line) => sum + line.amount, 0), total = Math.round((subtotal + extra - discount) * 100) / 100
  const received = order.mode === 'Branch drop-off' || order.status === 'In progress' || admin.state.deliveries.some(route => route.orderId === order.id && route.kind === 'Pickup' && route.branchReceivedAt)
  const editable = received && canEdit && !saved && !order.invoiceIssued && ['Pending', 'In progress'].includes(order.status)
  function confirm(event: FormEvent) {
    event.preventDefault()
    if (!editable) return
    const changed = lines.some((line, i) => line.quantity !== order.lines[i]?.quantity) || extra !== order.extraCharge || discount !== order.discount
    if (lines.some(line => !Number.isFinite(line.quantity) || line.quantity < 0 || (line.unit !== 'kg' && !Number.isInteger(line.quantity))) || !lines.some(line => line.quantity > 0) || total < 0 || discount > subtotal + extra) { setError('Enter valid received quantities and a discount within the assessed charges.'); return }
    if (changed && reason.trim().length < 5) { setError('Explain quantity or charge changes in at least five characters.'); return }
    const problem = operations.assessOrder(order.id, { lines, booked: order.lines.map(line => ({ ...line })), estimate: order.total, extra, discount, total, reason: reason.trim(), discrepancy: discrepancy.trim(), at: new Date().toISOString(), actor: admin.state.profileName })
    setError(problem ?? '')
  }
  const shown = saved?.lines ?? lines, booked = saved?.booked ?? order.lines
  return <form className="crm-form" onSubmit={confirm}><div className="crm-branch-lines"><table><thead><tr><th>Service / unit</th><th>Booked</th><th>Received</th><th>Rate</th><th>Final charge</th></tr></thead><tbody>{shown.map((line, index) => <tr key={line.itemId}><td>{line.name}<small> · {line.unit}</small></td><td>{booked[index]?.quantity ?? 0}</td><td>{editable ? <input aria-label={`Received quantity for ${line.name}`} type="number" required min={0} max={9999} step={line.unit === 'kg' ? '0.1' : '1'} value={quantities[index]} onChange={event => setQuantities(old => old.map((value, i) => i === index ? Number(event.target.value) : value))} /> : line.quantity}</td><td>{money(line.rate)}</td><td>{money(line.amount)}</td></tr>)}</tbody></table></div>
    <div className="crm-branch-grid"><label>Additional charges · INR<input type="number" required min={0} max={10000} step="0.01" disabled={!editable} value={saved?.extra ?? extra} onChange={event => setExtra(Number(event.target.value))} /></label><label>Discount · INR<input type="number" required min={0} max={subtotal + extra} step="0.01" disabled={!editable} value={saved?.discount ?? discount} onChange={event => setDiscount(Number(event.target.value))} /></label></div>
    <div className="crm-branch-totals"><div><span>Booked estimate</span><strong>{money(saved?.estimate ?? order.total)}</strong></div><div><span>Assessed total</span><strong>{money(saved?.total ?? total)}</strong></div><div><span>Difference</span><strong>{money((saved?.total ?? total) - (saved?.estimate ?? order.total))}</strong></div></div>
    <label>Item condition / discrepancies<textarea maxLength={500} disabled={!editable} value={saved?.discrepancy ?? discrepancy} onChange={event => setDiscrepancy(event.target.value)} placeholder="Missing items, damage or care concerns" /></label><label>Adjustment reason<textarea maxLength={500} disabled={!editable} value={saved?.reason ?? reason} onChange={event => setReason(event.target.value)} /></label>
    {saved && <p className="crm-branch-note">Confirmed by {saved.actor} · {displayDate(saved.at)}. Final charges are reflected in the order and draft invoice.</p>}{!saved && !editable && <p className="crm-branch-note">Assessment requires branch receipt and an open order before invoice issue.</p>}{error && <p className="crm-error" role="alert">{error}</p>}{editable && <div className="crm-dialog-actions"><button type="submit" className="crm-button">Confirm assessment</button></div>}
  </form>
}
function BookingForm({ order, canEdit }: { order: AdminOrder; canEdit: boolean }) {
  const admin = useAdmin(), riders = useCrmRiders(), current = riders.bookings[order.id]
  const [date, setDate] = useState(current?.date && current.date > dayKey() ? current.date : nextWorkingDate()), [time, setTime] = useState(current?.time ?? '09:00'), [reason, setReason] = useState(''), [error, setError] = useState('')
  const closed = closureReason(date), liveRoute = admin.state.deliveries.find(route => route.orderId === order.id && ['Scheduled', 'On route'].includes(route.status))
  const editable = canEdit && order.status === 'Pending' && !admin.state.deliveries.some(route => route.orderId === order.id && route.kind === 'Pickup' && route.handover)
  function submit(event: FormEvent) { event.preventDefault(); if (!editable) return; if (order.backendId) { setError('This local reschedule cannot change a Supabase booking.'); return }; setError(riders.changeBooking(order.id, date, time, reason) ?? '') }
  return <form className="crm-form" onSubmit={submit}><p className="crm-branch-note">Branch hours: Mon–Sat, 09:00–19:00 IST · closed Sundays and 25 December.</p><label>Customer booking date<input type="date" required min={dayKey()} max={shiftDay(dayKey(), 30)} disabled={!editable} value={date} onChange={event => { setDate(event.target.value); setError('') }} /></label>{closed && <p className="crm-branch-notice">{closed}</p>}<div className="crm-branch-slots">{branchSlots.map(slot => {
    const used = Object.entries(riders.bookings).filter(([id, booking]) => id !== order.id && booking.date === date && booking.time >= slot.id && booking.time < slot.end && admin.state.orders.some(item => item.id === id && item.branchId === order.branchId && item.status !== 'Cancelled')).length
    return <button type="button" key={slot.id} disabled={!editable || !!closed || used >= slot.capacity || new Date(`${date}T${slot.id}:00+05:30`).getTime() <= Date.now()} aria-pressed={time >= slot.id && time < slot.end} onClick={() => setTime(slot.id)}><strong>{slot.label}</strong><small>{slot.capacity - used} / {slot.capacity} places available</small></button>
  })}</div><label>Reschedule reason<textarea required minLength={5} maxLength={300} disabled={!editable} value={reason} onChange={event => setReason(event.target.value)} /></label>{liveRoute && <p className="crm-branch-notice">An active rider assignment exists. Review its schedule before changing this booking; rider tracking remains unchanged.</p>}{error && <p className="crm-error" role="alert">{error}</p>}{editable && <div className="crm-dialog-actions"><button type="submit" className="crm-button" disabled={!!closed}>Reschedule booking</button></div>}{!editable && <p className="crm-branch-note">Booking changes are available before pickup handover on pending orders.</p>}</form>
}
