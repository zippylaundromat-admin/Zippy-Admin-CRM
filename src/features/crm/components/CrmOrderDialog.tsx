import { OrderWorkbench } from '../branch/OrderWorkbench'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { AdminOrder } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { Dialog } from '@/features/crm/components/CrmDialog'
import { displayDate, money } from '@/utils/date'
import { useCrmAccess } from '../access/CrmAccessContext'
import { useCrmRiders } from '../delivery/CrmRiderProvider'
import { CrmRiderBadge } from '../delivery/CrmRiderBadge'
import { CrmAssignRiderDialog } from '../delivery/CrmAssignRiderDialog'
import { CrmBadge } from './CrmPrimitives'

export function CrmOrderDialog({ order, onClose, onCollect }: { order: AdminOrder; onClose: () => void; onCollect?: () => void }) {
  const access = useCrmAccess(), admin = useAdmin(), riders = useCrmRiders()
  const [error, setError] = useState(''), [tab, setTab] = useState('overview'), [assign, setAssign] = useState(false)
  const route = admin.state.deliveries.find(task => task.orderId === order.id && ['Scheduled', 'On route'].includes(task.status))
  const rider = admin.state.agents.find(agent => agent.id === route?.agentId)
  const booking = riders.bookings[order.id]
  const canAssign = order.mode === 'Pickup & delivery' && !route && ['Pending', 'Ready', 'Out for delivery'].includes(order.status) && !(order.status === 'Pending' && admin.state.deliveries.some(task => task.orderId === order.id && task.kind === 'Pickup' && task.status === 'Completed'))
  const next = !route && order.status === 'Pending' && order.mode === 'Branch drop-off' ? 'Start processing' : !route && order.status === 'In progress' ? 'Mark ready' : null
  function advance() { const result = admin.operate({ type: 'advance', id: order.id }); if (result.error) setError(result.error); else onClose() }
  return <><Dialog title={order.id} onClose={onClose} className="crm-dialog crm-order-popup"><div className="crm-form">
    <div className="crm-order-popup-heading"><div className="crm-customer-summary"><span>{order.snapshot.customer.split(' ').map(part => part[0]).slice(0, 2).join('')}</span><div><h3>{order.snapshot.customer}</h3><a href={`tel:${order.snapshot.phone.replace(/[^+\d]/g, '')}`}>{order.snapshot.phone}</a></div></div><CrmBadge status={order.status} /></div>
    <OrderWorkbench order={order} />
    <div className="crm-tabs" role="group" aria-label="Order details">{[{ value: 'overview', label: 'Overview' }, { value: 'items', label: `Items (${order.lines.length})` }, { value: 'activity', label: 'Activity' }].map(item => <button type="button" key={item.value} aria-pressed={tab === item.value} onClick={() => setTab(item.value)}>{item.label}</button>)}</div>
    {tab === 'overview' && <><dl className="crm-details"><div><dt>Branch</dt><dd>{order.snapshot.branch}</dd></div><div><dt>Service</dt><dd>{order.serviceName}</dd></div><div><dt>Due</dt><dd>{displayDate(order.dueDate)}</dd></div>{booking && <div><dt>Booking</dt><dd>{displayDate(booking.date)} · {booking.time} IST</dd></div>}<div><dt>Handover</dt><dd>{order.mode}</dd></div><div><dt>Address</dt><dd>{order.snapshot.address}</dd></div>{order.notes && <div><dt>Instructions</dt><dd>{order.notes}</dd></div>}<div><dt>Total</dt><dd>{money(order.total)}</dd></div><div><dt>Balance due</dt><dd><strong>{money(orderDue(order))}</strong></dd></div></dl>
      {route && <section className="crm-assigned-rider-card"><div><span className="crm-eyebrow">ASSIGNED RIDER · {route.kind}</span><strong>{rider?.name ?? 'Assigned rider'}</strong>{rider?.phone && <a href={`tel:${rider.phone.replace(/[^+\d]/g, '')}`}>{rider.phone}</a>}<small>{displayDate(route.date)} · {riders.routes[route.id]?.time ? `${riders.routes[route.id]!.time} IST` : route.window}</small></div><CrmRiderBadge task={route} /></section>}
    </>}
    {tab === 'items' && <ul className="crm-service-lines">{order.lines.map(line => <li key={line.itemId}><span>{line.name}<small>{line.quantity} {line.unit} × {money(line.rate)}</small></span><strong>{money(line.amount)}</strong></li>)}</ul>}
    {tab === 'activity' && <ol className="crm-timeline">{[...order.history].reverse().map(event => <li key={event.id}><strong>{event.title}</strong><p>{event.detail}</p><small>{displayDate(event.at)} · {event.actor}</small></li>)}</ol>}
    <div className="crm-quick-links"><Link to={`/crm/tracking/${order.id}`}>Tracking</Link><Link to={`/crm/billing/${order.id}`}>Invoice</Link></div>
    {error && <p className="crm-error" role="alert">{error}</p>}<div className="crm-dialog-actions"><button type="button" className="crm-button crm-button-light" onClick={onClose}>Close</button>{canAssign && access.can('delivery', 'manage') && <button type="button" className="crm-button crm-button-blue" onClick={() => setAssign(true)}>Assign rider</button>}{next && <button type="button" className="crm-button crm-button-blue" disabled={!access.can('orders', 'manage')} onClick={advance}>{next}</button>}{onCollect && orderDue(order) > 0 && order.status !== 'Cancelled' && access.can('payments', 'manage') && <button type="button" className="crm-button" onClick={onCollect}>Record collection</button>}</div>
  </div></Dialog>{assign && <CrmAssignRiderDialog order={order} onClose={() => setAssign(false)} />}</>
}
