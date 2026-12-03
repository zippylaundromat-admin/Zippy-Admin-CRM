import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useCrm } from '../context/CrmContext'
import { useCrmAccess } from '../access/CrmAccessContext'
import { CrmAssignRiderDialog } from '../delivery/CrmAssignRiderDialog'
import { CrmRiderBadge } from '../delivery/CrmRiderBadge'
import { matchesSearch } from '../utils/filters'
import { CrmBadge, CrmPanel } from './CrmPrimitives'
import { Icon } from '@/components/ui/Icon'
import { displayDate, money } from '@/utils/date'
import { Dialog } from '@/features/crm/components/CrmDialog'

export function CrmIncomingOrders() {
  const admin = useAdmin(), crm = useCrm(), access = useCrmAccess()
  const [assignId, setAssignId] = useState<string | null>(null), [all, setAll] = useState(false), [position, setPosition] = useState({ key: '', page: 1 })
  // Pending branch bookings appear immediately, independent of reporting dates.
  const incoming = admin.state.orders.filter(order => order.status === 'Pending' && (admin.branchId === 'all' || order.branchId === admin.branchId) && matchesSearch(crm.search, order.id, order.snapshot.customer, order.snapshot.phone, order.snapshot.branch, order.serviceName)).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
  const pageKey = `${admin.branchId}-${crm.search}-${incoming.map(order => order.id).join('|')}`
  const pageCount = Math.max(1, Math.ceil(incoming.length / 5)), page = Math.min(position.key === pageKey ? position.page : 1, pageCount)
  const assignment = admin.state.orders.find(order => order.id === assignId)
  function list(expanded = false) {
    return <div className="crm-incoming-list">{incoming.length ? incoming.slice(expanded ? (page - 1) * 5 : 0, expanded ? page * 5 : 3).map(order => {
      const route = admin.state.deliveries.find(task => task.orderId === order.id && ['Scheduled', 'On route'].includes(task.status))
      const rider = admin.state.agents.find(agent => agent.id === route?.agentId)
      return <article className="crm-incoming-row" key={order.id}>
        <div className="crm-incoming-person"><span className="crm-incoming-avatar">{order.snapshot.customer.split(' ').map(word => word[0]).slice(0, 2).join('')}</span><div><Link to={`/crm/orders/${order.id}`}><strong>{order.snapshot.customer}</strong></Link><small>{order.id} · {order.snapshot.branch}</small></div></div>
        <div className="crm-incoming-service"><strong>{order.serviceName}</strong><small>{order.mode === 'Branch drop-off' ? 'Branch drop-off' : 'Doorstep pickup'} · Due {displayDate(order.dueDate, true)}</small></div>
        <div className="crm-incoming-rider">{route ? <><strong>{rider?.name ?? 'Assigned rider'}</strong><CrmRiderBadge task={route} />{rider?.phone && <a href={`tel:${rider.phone.replace(/[^+\d]/g, '')}`}>{rider.phone}</a>}</> : <><CrmBadge status="Pending" /><small>{order.mode === 'Branch drop-off' ? 'At branch' : 'Rider unassigned'}</small></>}</div>
        <strong className="crm-incoming-amount">{money(order.total)}</strong>
        <div className="crm-incoming-actions">{!route && order.mode === 'Pickup & delivery' && access.can('delivery', 'manage') && <button type="button" className="crm-button crm-button-blue" onClick={() => setAssignId(order.id)}>Assign rider</button>}<Link className="crm-button crm-button-light" to={`/crm/${route ? 'tracking' : 'orders'}/${order.id}`}>{route ? 'Track' : 'View'}</Link></div>
      </article>
    }) : <div className="crm-incoming-empty"><Icon name="checkCircle" size={20} /><span>No incoming orders for this view.</span></div>}</div>
  }
  return <><CrmPanel title="Incoming orders" className="crm-incoming-panel" action={<div className="crm-incoming-heading"><span className="crm-count" aria-live="polite">{incoming.length} pending</span><button type="button" className="crm-text-button" onClick={() => setAll(true)}>View all</button></div>}><div className="crm-incoming-caption"><span><i />Branch bookings · all dates</span><span>Newest first</span></div>{list()}</CrmPanel>{all && <Dialog title={`Incoming orders · ${incoming.length}`} className="crm-dialog crm-record-popup" onClose={() => setAll(false)}>{list(true)}{incoming.length > 5 && <footer className="crm-record-pagination"><span aria-live="polite">{(page - 1) * 5 + 1}–{Math.min(page * 5, incoming.length)} of {incoming.length}</span><div><button type="button" aria-label="Previous incoming orders" disabled={page === 1} onClick={() => setPosition({ key: pageKey, page: page - 1 })}>‹</button><span>{page} / {pageCount}</span><button type="button" aria-label="Next incoming orders" disabled={page === pageCount} onClick={() => setPosition({ key: pageKey, page: page + 1 })}>›</button></div></footer>}</Dialog>}{assignment && <CrmAssignRiderDialog order={assignment} onClose={() => setAssignId(null)} />}</>
}
