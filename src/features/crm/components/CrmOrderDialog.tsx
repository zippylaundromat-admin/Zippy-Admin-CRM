import { useCrmAccess } from '../access/CrmAccessContext'
import { Link } from 'react-router-dom'
import { useState } from 'react'
import type { AdminOrder } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { Dialog } from '@/components/ui/Dialog'
import { displayDate, money } from '@/utils/date'
import { useCrmRiders } from '../delivery/CrmRiderProvider'
import { CrmBadge } from './CrmPrimitives'
export function CrmOrderDialog({ order, onClose, onCollect }: { order: AdminOrder; onClose: () => void; onCollect: () => void }) {
  const access = useCrmAccess(), admin = useAdmin(), riders = useCrmRiders(), [error, setError] = useState('')
  const next = order.status === 'Pending' && order.mode === 'Branch drop-off' ? 'Start processing' : order.status === 'In progress' ? 'Mark ready' : null
  function advance() { const result = admin.operate({ type: 'advance', id: order.id }); if (result.error) setError(result.error); else onClose() }
  return <Dialog title={`${order.id} · Order overview`} onClose={onClose} className="crm-dialog"><div className="crm-form"><CrmBadge status={order.status} /><div className="crm-customer-summary"><span>{order.snapshot.customer.split(' ').map(part => part[0]).slice(0, 2).join('')}</span><div><h3>{order.snapshot.customer}</h3><a href={`tel:${order.snapshot.phone.replace(/[^+\d]/g, '')}`}>{order.snapshot.phone}</a></div></div><dl className="crm-details"><div><dt>Branch</dt><dd>{order.snapshot.branch}</dd></div><div><dt>Customer booking</dt><dd>{riders.bookings[order.id] ? `${displayDate(riders.bookings[order.id]!.date)} · ${riders.bookings[order.id]!.time} IST` : 'Not recorded'}</dd></div><div><dt>Due date</dt><dd>{displayDate(order.dueDate)}</dd></div><div><dt>Handover</dt><dd>{order.mode}</dd></div><div><dt>Address</dt><dd>{order.snapshot.address}</dd></div><div><dt>Total</dt><dd>{money(order.total)}</dd></div><div><dt>Outstanding</dt><dd>{money(orderDue(order))}</dd></div></dl>
    <h3 className="crm-form-subheading">Services & items</h3><ul className="crm-service-lines">{order.lines.map(line => <li key={line.itemId}><span>{line.name}<small>{line.quantity} {line.unit} × {money(line.rate)}</small></span><strong>{money(line.amount)}</strong></li>)}</ul><h3 className="crm-form-subheading">Order timeline</h3><ol className="crm-timeline">{[...order.history].reverse().map(event => <li key={event.id}><strong>{event.title}</strong><p>{event.detail}</p><small>{displayDate(event.at)} · {event.actor}</small></li>)}</ol>
    <div className="crm-quick-links"><Link to={`/crm/orders/${order.id}`} onClick={onClose}>Full order ↗</Link><Link to={`/crm/tracking/${order.id}`} onClick={onClose}>Track order ↗</Link><Link to={`/crm/billing/${order.id}`} onClick={onClose}>Invoice ↗</Link><Link to={`/crm/orders/${order.id}/tags`} onClick={onClose}>Bag & item tags ↗</Link></div>
    {error && <p className="crm-error" role="alert">{error}</p>}<div className="crm-dialog-actions"><button type="button" className="crm-button crm-button-light" onClick={onClose}>Close</button>{order.mode === 'Pickup & delivery' && order.status === 'Pending' && <Link className="crm-button crm-button-blue" to="/crm/delivery" onClick={onClose}>Pickup assignment</Link>}{next && <button type="button" className="crm-button crm-button-blue" disabled={!access.can('orders', 'manage')} onClick={advance}>{next}</button>}{orderDue(order) > 0 && order.status !== 'Cancelled' && <button type="button" className="crm-button" onClick={onCollect}>Record collection</button>}</div>
  </div></Dialog>
}
