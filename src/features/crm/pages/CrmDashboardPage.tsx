import { useState } from 'react'
import type { AdminOrder, Payment } from '@/types/admin'
import { Icon, type IconName } from '@/components/ui/Icon'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { dayKey, displayDate, money } from '@/utils/date'
import { useCrm } from '../context/CrmContext'
import { useCrmAccess } from '../access/CrmAccessContext'
import { inPeriod, matchesSearch } from '../utils/filters'
import { Dialog } from '../components/CrmDialog'
import { CrmBadge } from '../components/CrmPrimitives'
import { CrmOrderDialog } from '../components/CrmOrderDialog'
import { CrmCollectionDialog } from '../components/CrmCollectionDialog'
import { CrmAssignRiderDialog } from '../delivery/CrmAssignRiderDialog'
import { CrmRiderBadge } from '../delivery/CrmRiderBadge'
import './crm-overview.css'

type Queue = 'new' | 'processing' | 'ready' | 'routes'
type Detail = Queue | 'active' | 'collections' | 'dues'
const queueLabels: Record<Queue, string> = { new: 'New orders', processing: 'Processing', ready: 'Ready', routes: 'With riders' }
const detailLabels: Record<Detail, string> = { ...queueLabels, active: 'Active orders', collections: 'Collections', dues: 'Outstanding balances' }

export function CrmDashboardPage() {
  const admin = useAdmin(), crm = useCrm()
  const [queue, setQueue] = useState<Queue>('new'), [detail, setDetail] = useState<Detail | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null), [assignId, setAssignId] = useState<string | null>(null), [collectId, setCollectId] = useState<string | null>(null)
  const ordersById = new Map(admin.state.orders.map(order => [order.id, order]))
  const scoped = admin.state.orders.filter(order => (admin.branchId === 'all' || order.branchId === admin.branchId) && matchesSearch(crm.search, order.id, order.snapshot.customer, order.snapshot.phone, order.snapshot.branch, order.serviceName)).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id, undefined, { numeric: true }))
  const liveRoutes = new Set(admin.state.deliveries.filter(route => ['Scheduled', 'On route'].includes(route.status)).map(route => route.orderId))
  const active = scoped.filter(order => !['Delivered', 'Cancelled'].includes(order.status))
  const groups: Record<Queue, AdminOrder[]> = {
    new: active.filter(order => order.status === 'Pending'),
    processing: active.filter(order => order.status === 'In progress'),
    ready: active.filter(order => order.status === 'Ready'),
    routes: active.filter(order => liveRoutes.has(order.id)),
  }
  const dues = scoped.filter(order => orderDue(order) > 0).sort((a, b) => orderDue(b) - orderDue(a))
  const payments = admin.state.payments.filter(payment => {
    const order = ordersById.get(payment.orderId)
    return payment.status === 'Succeeded' && payment.purpose === 'Order' && payment.method !== 'Wallet' && (admin.branchId === 'all' || payment.branchId === admin.branchId) && inPeriod(payment.createdAt, crm.from, crm.date) && matchesSearch(crm.search, payment.id, payment.orderId, order?.snapshot.customer ?? '', order?.snapshot.phone ?? '', order?.snapshot.branch ?? '', order?.serviceName ?? '')
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const metrics: { key: Detail; label: string; value: string; note: string; icon: IconName; tone: string }[] = [
    { key: 'active', label: 'Active orders', value: String(active.length), note: 'Open across all dates', icon: 'layers', tone: 'blue' },
    { key: 'ready', label: 'Ready for handover', value: String(groups.ready.length), note: 'Awaiting next step', icon: 'checkCircle', tone: 'teal' },
    { key: 'collections', label: 'Collections', value: money(payments.reduce((sum, payment) => sum + payment.amount, 0)), note: 'Selected period · cash & digital', icon: 'wallet', tone: 'blue' },
    { key: 'dues', label: 'Outstanding', value: money(dues.reduce((sum, order) => sum + orderDue(order), 0)), note: `${dues.length} orders with a balance`, icon: 'coins', tone: 'pink' },
  ]
  const selected = ordersById.get(selectedId ?? ''), assignment = ordersById.get(assignId ?? ''), collection = ordersById.get(collectId ?? '')
  const detailRows = detail === 'active' ? active : detail === 'dues' ? dues : detail && detail !== 'collections' ? groups[detail] : []
  const contextKey = `${admin.branchId}-${crm.search}`
  return <div className="crm-overview">
    <section className="co-metrics" aria-label="Branch operational KPIs">{metrics.map(metric => <button type="button" className={`co-metric co-tone-${metric.tone}`} key={metric.key} onClick={() => setDetail(metric.key)} aria-label={`View ${metric.label.toLowerCase()}: ${metric.value}`}>
      <span className="co-metric-top"><span>{metric.label}</span><span className="co-metric-icon"><Icon name={metric.icon} size={18} /></span></span>
      <strong>{metric.value}</strong><span className="co-metric-note">{metric.note}</span>
    </button>)}</section>

    <section className="co-queue" aria-labelledby="co-queue-title">
      <header className="co-queue-heading"><div className="co-queue-title"><span className="co-queue-icon"><Icon name="receipt" size={23} /></span><div><h2 id="co-queue-title">{queueLabels[queue]}<span className="co-count" aria-label={`${groups[queue].length} orders`}>{groups[queue].length}</span></h2><p>{queue === 'new' ? 'Incoming branch orders, newest first' : 'Open branch orders'}</p></div></div><button type="button" className="co-view-all" onClick={() => setDetail(queue)}>View all<Icon name="eye" size={16} /></button></header>
      <div className="co-queue-toolbar"><div className="co-queue-tabs" role="group" aria-label="Overview order queues">{(Object.keys(queueLabels) as Queue[]).map(key => <button key={key} type="button" aria-pressed={queue === key} onClick={() => setQueue(key)}>{queueLabels[key]}<span>{groups[key].length}</span></button>)}</div><span className="co-queue-scope">All dates</span></div>
      <OverviewOrderList key={`${contextKey}-${queue}`} rows={groups[queue]} onView={setSelectedId} onAssign={setAssignId} pageSize={4} />
    </section>

    {detail && <Dialog title={detailLabels[detail]} className="co-detail-popup" onClose={() => setDetail(null)}>
      {detail === 'collections' ? <div className="co-receipts"><div className="co-dialog-summary"><span>{displayDate(crm.from, true)}{crm.from !== crm.date ? ` – ${displayDate(crm.date, true)}` : ''} · {payments.length} receipts</span><strong>{metrics.find(metric => metric.key === 'collections')?.value}</strong></div><ReceiptList key={`${contextKey}-${crm.from}-${crm.date}`} payments={payments} onView={setSelectedId} /></div> : <OverviewOrderList key={`${contextKey}-${detail}`} rows={detailRows} onView={setSelectedId} onAssign={setAssignId} pageSize={5} balance={detail === 'dues'} />}
    </Dialog>}
    {selected && <CrmOrderDialog order={selected} onClose={() => setSelectedId(null)} onCollect={() => { setSelectedId(null); setCollectId(selected.id) }} />}
    {assignment && <CrmAssignRiderDialog order={assignment} onClose={() => setAssignId(null)} />}
    {collection && <CrmCollectionDialog order={collection} onClose={() => setCollectId(null)} />}
  </div>
}

function OverviewOrderList({ rows, onView, onAssign, pageSize, balance = false }: { rows: AdminOrder[]; onView: (id: string) => void; onAssign: (id: string) => void; pageSize: number; balance?: boolean }) {
  const admin = useAdmin(), access = useCrmAccess(), [requestedPage, setPage] = useState(1)
  const pages = Math.max(1, Math.ceil(rows.length / pageSize)), page = Math.min(requestedPage, pages)
  const today = dayKey()
  if (!rows.length) return <div className="co-empty"><span><Icon name="checkCircle" size={26} /></span><h3>No orders in this queue</h3><p>{admin.state.orders.length ? 'Try another queue, branch or search.' : 'New branch orders will appear here.'}</p></div>
  return <div className="co-order-list">
    <div className="co-column-labels" aria-hidden="true"><span>Order / customer</span><span>Service</span><span>Due</span><span>Rider / status</span><span>{balance ? 'Balance' : 'Total'}</span><span>Action</span></div>
    {rows.slice((page - 1) * pageSize, page * pageSize).map(order => {
      const route = admin.state.deliveries.find(task => task.orderId === order.id && ['Scheduled', 'On route'].includes(task.status))
      const rider = admin.state.agents.find(agent => agent.id === route?.agentId)
      const collectedPickup = admin.state.deliveries.some(task => task.orderId === order.id && task.kind === 'Pickup' && task.status === 'Completed')
      const canAssign = order.mode === 'Pickup & delivery' && !route && ['Pending', 'Ready', 'Out for delivery'].includes(order.status) && !(order.status === 'Pending' && collectedPickup) && access.can('delivery', 'manage')
      return <article className="co-order" key={order.id} aria-label={`${order.id}, ${order.snapshot.customer}`}>
        <div className="co-order-person"><span className="co-avatar" aria-hidden="true">{order.snapshot.customer.split(' ').map(part => part[0]).slice(0, 2).join('')}</span><div><button type="button" onClick={() => onView(order.id)}>{order.snapshot.customer}</button><small>{order.id} · {order.snapshot.branch}</small></div></div>
        <div className="co-order-service"><strong>{order.serviceName}</strong><small>{order.mode === 'Branch drop-off' ? 'Branch drop-off' : 'Pickup & delivery'}</small></div>
        <div className="co-order-due"><strong className={order.dueDate < today && !['Delivered', 'Cancelled'].includes(order.status) ? 'is-overdue' : ''}>{displayDate(order.dueDate, true)}</strong><small>{order.dueDate === today ? 'Due today' : order.dueDate < today && !['Delivered', 'Cancelled'].includes(order.status) ? 'Overdue' : 'Scheduled'}</small></div>
        <div className="co-order-rider">{route ? <><strong>{rider?.name ?? 'Assigned rider'}</strong><CrmRiderBadge task={route} /></> : <><CrmBadge status={order.status} /><small>{canAssign ? 'Rider unassigned' : order.mode === 'Branch drop-off' ? 'At branch' : 'No active rider'}</small></>}</div>
        <div className="co-order-total"><small className="co-mobile-label">{balance ? 'Balance' : 'Total'}</small><strong>{money(balance ? orderDue(order) : order.total)}</strong></div>
        <div className="co-order-actions">{canAssign && <button type="button" className="co-assign" onClick={() => onAssign(order.id)} aria-label={`Assign rider to ${order.id}`}>Assign rider</button>}<button type="button" className="co-view" onClick={() => onView(order.id)} aria-label={`View order ${order.id}`}>View</button></div>
      </article>
    })}
    <OverviewPagination page={page} pages={pages} size={pageSize} total={rows.length} onPage={setPage} />
  </div>
}

function ReceiptList({ payments, onView }: { payments: Payment[]; onView: (id: string) => void }) {
  const admin = useAdmin(), [requestedPage, setPage] = useState(1)
  const pages = Math.max(1, Math.ceil(payments.length / 5)), page = Math.min(requestedPage, pages)
  if (!payments.length) return <div className="co-empty"><span><Icon name="wallet" size={26} /></span><h3>No collections in this period</h3><p>Choose a different date range to see receipts.</p></div>
  return <><div className="co-receipt-list">{payments.slice((page - 1) * 5, page * 5).map(payment => {
    const order = admin.state.orders.find(row => row.id === payment.orderId)
    return <article className="co-receipt" key={payment.id}><div><strong>{order?.snapshot.customer ?? payment.orderId}</strong><small>{payment.id} · {payment.orderId}</small></div><div><strong>{payment.method}</strong><small>{displayDate(payment.createdAt, true)}</small></div><strong>{money(payment.amount)}</strong><button type="button" className="co-view" onClick={() => onView(payment.orderId)} aria-label={`View order for receipt ${payment.id}`}>View</button></article>
  })}</div><OverviewPagination page={page} pages={pages} size={5} total={payments.length} onPage={setPage} /></>
}

function OverviewPagination({ page, pages, size, total, onPage }: { page: number; pages: number; size: number; total: number; onPage: (page: number) => void }) {
  return <footer className="co-pagination"><span aria-live="polite">{(page - 1) * size + 1}–{Math.min(page * size, total)} of {total}</span><div><button type="button" disabled={page === 1} aria-label="Previous overview page" onClick={() => onPage(page - 1)}><Icon name="chevron" size={16} className="co-previous" /></button><span>{page} / {pages}</span><button type="button" disabled={page === pages} aria-label="Next overview page" onClick={() => onPage(page + 1)}><Icon name="chevron" size={16} /></button></div></footer>
}
