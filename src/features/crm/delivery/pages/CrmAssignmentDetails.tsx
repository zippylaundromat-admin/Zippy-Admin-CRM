import { useState, type ReactNode } from 'react'
import { Dialog } from '../../components/CrmDialog'
import { Link } from 'react-router-dom'
import type { AdminOrder, DeliveryTask } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { displayDate, money } from '@/utils/date'
import { useCrmOperations } from '../../operations/context/CrmOperationsProvider'
import { CrmRiderCollections } from '../../components/CrmRiderCollections'
import { useCrmRiders } from '../CrmRiderProvider'
import { isActiveCrmOrder } from '../../orders/data/useCrmOrderLive'
import './crm-assignments.css'

export function assignmentTime(value?: string) {
  if (!value) return 'Not recorded'
  if (value.length === 10) return displayDate(value)
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(value)) + ' IST'
}

export function completionTime(task: DeliveryTask) {
  return [...task.history].reverse().find(event => event.title === 'Completed')?.at ?? task.branchReceivedAt
}

export function CrmAssignmentDetails({ order, task, children }: { order: AdminOrder | undefined; task?: DeliveryTask; children: ReactNode }) {
  const [photo, setPhoto] = useState(false)
  const admin = useAdmin(), rider = admin.state.agents.find(agent => agent.id === task?.agentId)
  const operations = useCrmOperations(), proof = task ? operations.proofs[task.id] : undefined, deliveryAddress = order ? operations.orderAddresses[order.id] : undefined
  const riders = useCrmRiders(), response = task ? riders.responses[task.id] : undefined
  const route = task ? riders.routes[task.id] : undefined
  const booking = order ? riders.bookings[order.id] : undefined
  const replacement = admin.state.deliveries.find(row => row.id === (response?.replacementId ?? route?.rescheduled?.replacementId))
  const pickup = task ? task.kind === 'Pickup' : order?.status === 'Pending'
  const history = [...(task?.history ?? order?.history ?? []), ...(route?.events ?? [])].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime())
  return <div className="crm-assignments-detail">
    <div className="crm-assignments-detail-grid">
      <section><h3>Order & customer</h3><dl>
        <div><dt>Order</dt><dd>{order?.id ?? task?.orderId}</dd></div>
        <div><dt>Customer</dt><dd>{order?.snapshot.customer ?? 'Unavailable'}</dd></div>
        <div><dt>Phone</dt><dd>{order?.snapshot.phone ? <a href={`tel:${order.snapshot.phone.replace(/[^+\d]/g, '')}`}>{order.snapshot.phone}</a> : 'Unavailable'}</dd></div>
        <div><dt>Branch</dt><dd>{order?.snapshot.branch ?? 'Unavailable'}</dd></div>
        <div><dt>Order status</dt><dd>{order?.status ?? 'Unavailable'}</dd></div>
        <div><dt>Customer booking</dt><dd>{booking ? `${displayDate(booking.date)} · ${booking.time} IST · ${booking.window}` : 'Not recorded for this order'}</dd></div>
        <div><dt>Created / due</dt><dd>{assignmentTime(order?.createdAt)} / {assignmentTime(order?.dueDate)}</dd></div>
        <div><dt>Total / paid</dt><dd>{order ? `${money(order.total)} / ${money(order.paid)}` : 'Unavailable'}</dd></div>
        <div><dt>Order notes</dt><dd>{order?.notes || 'No notes'}</dd></div>
      </dl></section>
      <section><h3>Rider & route</h3><dl>
        <div><dt>Rider</dt><dd>{task ? rider?.name ?? 'Rider unavailable' : 'Not assigned'}</dd></div>
        <div><dt>Rider phone</dt><dd>{rider?.phone ? <a href={`tel:${rider.phone.replace(/[^+\d]/g, '')}`}>{rider.phone}</a> : 'Not available'}</dd></div>
        <div><dt>Scheduled</dt><dd>{task ? `${displayDate(task.date)} · ${task.window}` : 'Choose when assigning'}</dd></div>
        {route?.time && <div><dt>Route time</dt><dd>{route.time} IST</dd></div>}
        {route?.arrivedAt && <div><dt>Arrived</dt><dd>{assignmentTime(route.arrivedAt)}</dd></div>}
        {route?.rescheduled && <><div><dt>New appointment</dt><dd>{displayDate(route.rescheduled.date)} · {route.rescheduled.time} IST</dd></div><div><dt>Reschedule reason</dt><dd>{route.rescheduled.reason}<small>Recorded {assignmentTime(route.rescheduled.at)}</small></dd></div></>}
        {deliveryAddress && <div><dt>Recipient</dt><dd>{deliveryAddress.recipient} · {deliveryAddress.phone}</dd></div>}<div><dt>Pickup</dt><dd>{(pickup ? order?.snapshot.address : order?.snapshot.branchAddress) || 'Address unavailable'}</dd></div>
        <div><dt>Drop</dt><dd>{(pickup ? order?.snapshot.branchAddress : order?.snapshot.address) || 'Address unavailable'}</dd></div>
        <div><dt>Rider notes</dt><dd>{task?.notes || 'No notes'}</dd></div>
        {response && <><div><dt>Rider response</dt><dd>{response.status} · {assignmentTime(response.at)}</dd></div>{response.status === 'Rejected' && <div><dt>Rejection reason</dt><dd>{response.reason}</dd></div>}</>}{replacement && <div><dt>Reassigned to</dt><dd>{admin.state.agents.find(agent => agent.id === replacement.agentId)?.name ?? 'Rider unavailable'}<small>{displayDate(replacement.date)} · {replacement.window}</small></dd></div>}
      </dl></section>
      <section><h3>Handover proof</h3>{task?.handover ? <dl>
        <div><dt>Confirmed</dt><dd>{assignmentTime(task.handover.verifiedAt)}</dd></div>
        <div><dt>Recorded by</dt><dd>{task.handover.actor}</dd></div>
        {pickup && <><div><dt>Collected</dt><dd>{task.handover.garments} garments · {task.handover.bags} bags</dd></div><div><dt>Photo reference</dt><dd>{task.handover.photo || 'Not recorded'}<small>{proof ? `Photo added ${assignmentTime(proof.addedAt)}` : 'Legacy filename only; image was not recorded.'}</small></dd></div></>}
        <div><dt>Handover notes</dt><dd>{task.handover.notes || 'No notes'}</dd></div>
        {pickup && <div><dt>Branch receipt</dt><dd>{assignmentTime(task.branchReceivedAt)}</dd></div>}
        <div><dt>Completed</dt><dd>{task.status === 'Completed' ? assignmentTime(completionTime(task)) : 'Not completed'}</dd></div>
      </dl> : <p>{task?.status === 'Completed' ? 'No handover proof was recorded for this route.' : 'Handover has not been recorded.'}</p>}{proof && <><button type="button" className="crm-text-button" onClick={() => setPhoto(true)}>View pickup photo</button>{photo && <Dialog title="Pickup photo" className="crm-proof-dialog" onClose={() => setPhoto(false)}><figure className="crm-proof-preview"><img src={proof.dataUrl} alt={`Pickup laundry proof for ${task?.orderId}`} /><figcaption>{proof.name}<br />Added {assignmentTime(proof.addedAt)} · Handover {assignmentTime(task?.handover?.verifiedAt)}</figcaption></figure></Dialog>}</>}</section>
    </div>
    {order && <CrmRiderCollections readOnly order={order} {...(task ? { routeId: task.id } : {})} />}
    {order && <section className="crm-assignments-services"><h3>Services · {order.bagCount} bags</h3><ul>{order.lines.map(line => <li key={line.itemId}>{line.name} · {line.quantity} {line.unit} · {money(line.amount)}</li>)}</ul></section>}
    {history.length > 0 && <section className="crm-assignments-history"><h3>Route history · times in IST</h3><ol>{history.map(event => <li key={event.id}><strong>{event.title}</strong><time dateTime={event.at}>{assignmentTime(event.at)}</time><p>{event.detail} · {event.actor}</p></li>)}</ol></section>}
    <div className="crm-assignments-actions">{order && isActiveCrmOrder(order) && <Link className="crm-text-button" to={`/crm/tracking/${encodeURIComponent(order.id)}`}>Open tracking</Link>}{children}</div>
  </div>
}
