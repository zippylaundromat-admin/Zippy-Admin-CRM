import { orderWorkflow, useBranchWorkflows } from '../branch/store'
import { useState } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useCrm } from '../context/CrmContext'
import { inPeriod, matchesSearch } from '../utils/filters'
import { CrmBadge, CrmPanel, CrmTable, CrmSkeletonBar } from './CrmPrimitives'
import { CrmOrdersOrderDialog } from '../orders/components/CrmOrdersOrderDialog'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { displayDate, money } from '@/utils/date'
import type { AdminOrder } from '@/types/admin'
import { isActiveCrmOrder } from '../orders/data/useCrmOrderLive'

function liveOrderStatus(order: AdminOrder) {
  switch (order.processingStatus) {
    case 'placed': return 'Pending'
    case 'confirmed': return 'Accepted'
    case 'scheduled': return 'Scheduled'
    case 'picked_up': return 'Picked up'
    case 'received': return 'Received'
    case 'cleaning': return 'Processing'
    case 'quality_check': return 'Quality check'
    case 'ready': return 'Ready'
    case 'out_for_delivery': return 'Out for delivery'
    case 'delivered': return 'Delivered'
    case 'cancelled': return 'Cancelled'
    case 'rejected': return 'Rejected'
    default: return order.status
  }
}

function completedAtForOrder(order: AdminOrder) {
  return order.history.reduce((latest, event) =>
    (event.eventType === 'fulfillment_complete' || event.eventType === 'processing_complete_counter') && event.at > latest
      ? event.at
      : latest, '') || order.createdAt
}

export function CrmOrderQueue({ compact = false }: { compact?: boolean }) {
  useBranchWorkflows()
  const [source, setSource] = useState('all'), [routeFilter, setRouteFilter] = useState('all'), [riderFilter, setRiderFilter] = useState('all'), [allStatus, setAllStatus] = useState('all')
  const admin = useAdmin(), crm = useCrm(), [status, setStatus] = useState('active'), [sort, setSort] = useState('recent'), [selected, setSelected] = useState<string | null>(null)
  const routeFor = (order: AdminOrder) => admin.state.deliveries.filter(task => task.orderId === order.id)
  const filtered = admin.state.orders.filter(order => {
    const routes = routeFor(order)
    const routeMatches = status !== 'all' || routeFilter === 'all' || routes.some(route => route.kind === routeFilter)
    const riderMatches = status !== 'all' || riderFilter === 'all' || routes.some(route => route.agentId === riderFilter)
    const statusMatches = status !== 'all' || allStatus === 'all' || liveOrderStatus(order) === allStatus
    const dateMatches = inPeriod(order.createdAt, crm.from, crm.date)
    return !!order.backendId && (admin.branchId === 'all' || order.branchId === admin.branchId) && dateMatches && matchesSearch(crm.search, order.id, order.backendId, order.orderNumber ?? '', order.snapshot.customer, order.snapshot.phone, order.snapshot.branch, order.serviceName, order.creatorName ?? '') && (source === 'all' || orderWorkflow(order).source === source) && routeMatches && riderMatches && statusMatches
  })
  const counts = {
    active: filtered.filter(isActiveCrmOrder).length,
    Pending: filtered.filter(order => liveOrderStatus(order) === 'Pending').length,
    Ready: filtered.filter(order => liveOrderStatus(order) === 'Ready').length,
    Delivered: filtered.filter(order => liveOrderStatus(order) === 'Delivered').length,
    Cancelled: filtered.filter(order => liveOrderStatus(order) === 'Cancelled').length,
    all: filtered.length,
  }
  const rows = filtered.filter(order => status === 'all' || (status === 'active' ? isActiveCrmOrder(order) : liveOrderStatus(order) === status)).sort((a, b) => sort === 'due' ? a.dueDate.localeCompare(b.dueDate) || b.createdAt.localeCompare(a.createdAt) : sort === 'balance' ? orderDue(b) - orderDue(a) : status === 'Delivered' ? completedAtForOrder(b).localeCompare(completedAtForOrder(a)) || b.createdAt.localeCompare(a.createdAt) : b.createdAt.localeCompare(a.createdAt))
  const tabs = [{ value: 'active', label: 'Active', count: counts.active }, { value: 'Pending', label: 'Pending', count: counts.Pending }, { value: 'Ready', label: 'Ready', count: counts.Ready }, ...(!compact ? [{ value: 'Delivered', label: 'Completed', count: counts.Delivered }, { value: 'Cancelled', label: 'Cancelled', count: counts.Cancelled }, { value: 'all', label: 'All Orders', count: counts.all }] : [])]
  const order = admin.state.orders.find(row => row.id === selected)
  return <><CrmPanel className="crm-orders-queue" title={compact ? 'Order queue' : 'Branch orders'} action={<span className="crm-count" aria-live="polite">{admin.ordersError || (admin.ordersLoading ? <CrmSkeletonBar label="Loading order count" /> : `${rows.length} shown · ${filtered.length} total`)}</span>}>
    <div className="crm-queue-tools"><div className="crm-tabs" role="group" aria-label="Filter order status">{tabs.map(item => <button type="button" key={item.value} aria-pressed={status === item.value} onClick={() => setStatus(item.value)}>{item.label}<span aria-label={`${item.count} orders`}>{item.count}</span></button>)}</div><label className="crm-sort"><span className="sr-only">Order source</span><select value={source} onChange={event => setSource(event.target.value)}><option value="all">All sources</option>{['Customer App', 'Rider Booking', 'Counter'].map(value => <option key={value}>{value}</option>)}</select></label>{status === 'all' && <><label className="crm-sort"><span className="sr-only">Route filter</span><select value={routeFilter} onChange={event => setRouteFilter(event.target.value)}><option value="all">All routes</option><option value="Pickup">Pickup</option><option value="Delivery">Drop</option></select></label><label className="crm-sort"><span className="sr-only">Rider filter</span><select value={riderFilter} onChange={event => setRiderFilter(event.target.value)}><option value="all">All riders</option>{admin.state.agents.map(agent => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</select></label><label className="crm-sort"><span className="sr-only">Live status filter</span><select value={allStatus} onChange={event => setAllStatus(event.target.value)}><option value="all">All statuses</option>{['Pending', 'Accepted', 'Scheduled', 'Picked up', 'Received', 'Processing', 'Quality check', 'Ready', 'Out for delivery', 'Delivered', 'Cancelled', 'Rejected'].map(value => <option key={value}>{value}</option>)}</select></label></>}<label className="crm-sort"><span className="sr-only">Sort CRM orders</span><select value={sort} onChange={event => setSort(event.target.value)}><option value="due">Due date first</option><option value="recent">Newest first</option><option value="balance">Highest balance</option></select></label></div>
    <CrmTable<AdminOrder> key={`${source}-${status}-${sort}-${crm.range}-${crm.search}-${crm.from}-${crm.date}-${admin.branchId}`} rows={rows} loading={admin.ordersLoading && !admin.ordersError} label="CRM order work queue" pageSize={5} onView={row => setSelected(row.id)} columns={[
      { key: 'order', label: 'Order & customer', render: row => <button type="button" className="crm-order-link" onClick={() => setSelected(row.id)}><strong>{row.id}</strong><small>{row.snapshot.recipient || row.snapshot.customer}</small></button> },
      { key: 'care', label: 'Care details', render: row => { const kinds = [...new Set(routeFor(row).map(task => task.kind))]; const assignment = kinds.length > 1 ? 'Both · Pickup + Drop' : kinds[0] === 'Delivery' ? 'Drop assignment' : kinds[0] === 'Pickup' ? 'Pickup assignment' : 'No rider assignment'; return <span className="crm-cell-stack"><strong>{row.serviceName}</strong><small>{row.snapshot.branch} · {orderWorkflow(row).source}{row.sourceApplication === 'partner' && row.creatorName ? ` – Created by ${row.creatorName}` : ''}</small><small>{assignment}</small></span> } },
      { key: 'due', label: 'Due date', render: row => <span className="crm-cell-stack"><strong>{displayDate(row.dueDate, true)}</strong><small>{row.mode === 'Branch drop-off' ? 'At branch' : 'Doorstep service'}</small></span> },
      { key: 'status', label: 'Progress', render: row => <CrmBadge status={liveOrderStatus(row)} /> },
      { key: 'amount', label: 'Price · pending', render: row => <span className="crm-cell-stack"><strong className="crm-amount">{money(row.total)}</strong><small>{orderDue(row) > 0 ? `${money(orderDue(row))} pending` : 'Settled'}</small></span> },
      { key: 'action', label: 'Next step', render: row => <button type="button" className="crm-text-button" onClick={() => setSelected(row.id)}>View order</button> },
    ]} />
  </CrmPanel>{order && <CrmOrdersOrderDialog order={order} onClose={() => setSelected(null)} />}</>
}
