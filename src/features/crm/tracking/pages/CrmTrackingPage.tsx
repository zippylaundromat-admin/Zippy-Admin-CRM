import { lazy, Suspense, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import type { AdminOrder } from '@/types/admin'
import { displayDate } from '@/utils/date'
import { useCrm } from '../../context/CrmContext'
import { inPeriod, matchesSearch } from '../../utils/filters'
import { CrmBadge, CrmPanel, CrmTable, CrmSkeleton, CrmSkeletonBar } from '../../components/CrmPrimitives'
import { useCrmRiders } from '../../delivery/CrmRiderProvider'
import { CrmRiderBadge } from '../../delivery/CrmRiderBadge'
import { isActiveCrmOrder } from '../../orders/data/useCrmOrderLive'

const CrmTrackingDetailPage = lazy(() => import('./CrmTrackingDetailPage').then(module => ({ default: module.CrmTrackingDetailPage })))

export function CrmTrackingPage() {
  const { id } = useParams()
  return id ? <Suspense fallback={<CrmPanel title="Tracking details"><CrmSkeleton variant="detail" rows={6} /></CrmPanel>}><CrmTrackingDetailPage /></Suspense> : <TrackingBoard />
}

function TrackingBoard() {
  const admin = useAdmin(), crm = useCrm(), riders = useCrmRiders()
  const [status, setStatus] = useState('active')
  const riderByRoute = new Map(admin.state.agents.map(agent => [`${agent.branchId}:${agent.id}`, agent]))
  const routeSearch = new Map<string, string[]>()
  admin.state.deliveries.forEach(route => {
    if (admin.branchId !== 'all' && route.branchId !== admin.branchId) return
    const rider = riderByRoute.get(`${route.branchId}:${route.agentId}`)
    const values = routeSearch.get(route.orderId) ?? []
    values.push(route.id, route.kind, route.date, route.window, route.agentId, rider?.name ?? '', rider?.phone ?? '')
    routeSearch.set(route.orderId, values)
  })
  const rows = admin.state.orders.filter(order =>
    (admin.branchId === 'all' || order.branchId === admin.branchId) &&
    inPeriod(order.createdAt, crm.from, crm.date) &&
    matchesSearch(crm.search, order.id, order.backendId ?? '', order.orderNumber ?? '', order.snapshot.customer, order.snapshot.phone, order.serviceName,
      order.creatorName ?? '', order.snapshot.branch, order.snapshot.address, order.snapshot.pickupAddress ?? '', order.snapshot.deliveryAddress ?? '',
      order.sourceApplication ?? '', order.mode, order.status, order.processingStatus ?? '',
      ...(routeSearch.get(order.id) ?? [])) &&
    (status === 'all' || (status === 'active' ? isActiveCrmOrder(order) : order.status === status))).sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  return <CrmPanel title="Order tracking" subtitle="Live branch order milestones and rider activity">
    <div className="crm-queue-tools">
      <label className="crm-sort">Order stage <select value={status} onChange={event => setStatus(event.target.value)}>
        {['active', 'all', 'Pending', 'In progress', 'Ready', 'Out for delivery', 'Delivered', 'Cancelled', 'Rejected'].map(value =>
          <option key={value} value={value}>{value === 'active' ? 'Active stages' : value === 'all' ? 'All stages' : value}</option>)}
      </select></label>
    </div>
    {admin.ordersLoading && !admin.state.orders.length ? <CrmSkeleton variant="rows" />
      : admin.ordersError && !admin.state.orders.length ? <p className="crm-tracking-board-state crm-tracking-board-error" role="alert">{admin.ordersError}</p>
      : <CrmTable<AdminOrder> key={`${status}-${crm.range}-${crm.search}-${crm.from}-${crm.date}-${admin.branchId}`} rows={rows} label="CRM order tracking board" columns={[
      { key: 'order', label: 'Order & customer', render: order => <Link className="crm-order-link" to={`/crm/tracking/${encodeURIComponent(order.id)}`}><strong>{order.id}</strong><small>{order.snapshot.customer}</small></Link> },
      { key: 'branch', label: 'Processing branch', render: order => order.snapshot.branch },
      { key: 'status', label: 'Current milestone', render: order => <CrmBadge status={order.status} /> },
      { key: 'booking', label: 'Customer booking', render: order => {
        const slot = riders.requestedSlot(order.id)
        return slot ? <span className="crm-cell-stack"><strong>{displayDate(slot.date)}</strong><small>{slot.time} IST</small></span> : 'Not recorded'
      } },
      { key: 'task', label: 'Assigned route', render: order => {
        const task = admin.state.deliveries.find(row => row.orderId === order.id && row.agentId && ['Scheduled', 'On route'].includes(row.status))
        return task ? <span className="crm-cell-stack"><CrmRiderBadge task={task} /><small>{task.kind} · {admin.state.agents.find(agent => agent.id === task.agentId)?.name ?? 'Rider'}</small></span>
          : !riders.deliveryReady ? riders.deliveryError ? 'Route data unavailable' : <CrmSkeletonBar label="Loading route" />
          : order.mode === 'Branch drop-off' ? 'Branch handover' : 'No active route'
      } },
      { key: 'action', label: 'Tracking', render: order => <Link className="crm-text-button" to={`/crm/tracking/${encodeURIComponent(order.id)}`}>Open tracking</Link> },
      ]} />}
  </CrmPanel>
}
