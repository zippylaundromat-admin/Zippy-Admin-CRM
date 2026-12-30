import { CrmSkeleton } from '@/features/crm/components/CrmPrimitives'
import { Link, useParams } from 'react-router-dom'
import type { AdminOrder, DeliveryTask, OrderEvent } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { displayDate } from '@/utils/date'
import { CrmBadge, CrmPanel } from '../../components/CrmPrimitives'
import { CrmMissing, CrmRecordHeader } from '../../components/CrmRecordHeader'
import { useCrmAccess } from '../../access/CrmAccessContext'
import { useCrmRiders } from '../../delivery/CrmRiderProvider'
import { CrmAssignmentEssentials } from '../../delivery/pages/CrmAssignmentEssentials'
import { assignmentTime } from '../../delivery/pages/CrmAssignmentDetails'
import type { CrmRoute } from '../../delivery/crmDeliveryRepository'
import './crm-tracking.css'

interface TrackingMilestone {
  id: string
  at: string
  title: string
  detail: string
  actor: string
  route?: 'Pickup' | 'Delivery'
}

function isCrmRoute(task: DeliveryTask): task is CrmRoute {
  return !!task.backendId && 'remoteStatus' in task
}

function milestoneTimeline(order: AdminOrder, routes: CrmRoute[], canViewDelivery: boolean) {
  const milestones: TrackingMilestone[] = []
  const events = order.history.filter(event => canViewDelivery || (!event.fulfillmentId && !event.eventType?.startsWith('fulfillment_')))
  const add = (milestone: TrackingMilestone) => {
    const timestamp = Date.parse(milestone.at)
    if (Number.isFinite(timestamp)) milestones.push(milestone)
  }

  events.forEach((event: OrderEvent) => {
    const route = routes.find(item => item.backendId === event.fulfillmentId)
    add({
      id: `order:${event.id}`,
      at: event.at,
      title: event.eventType === 'fulfillment_start' && route ? `${route.kind} route started` : event.title,
      detail: event.detail,
      actor: event.actor,
      ...(route ? { route: route.kind } : {}),
    })
  })

  if (!events.some(event => /order (placed|created)|booking created/i.test(event.title) || Date.parse(event.at) === Date.parse(order.createdAt))) {
    add({ id: 'order:created', at: order.createdAt, title: 'Order placed', detail: 'Booking recorded.', actor: 'System' })
  }

  routes.forEach(route => {
    const routeTitle = route.kind === 'Delivery' ? 'Drop' : 'Pickup'
    const addRouteMilestone = (key: string, at: string | null | undefined, title: string, detail = '') => {
      if (!at || events.some(event => event.fulfillmentId === route.backendId && Date.parse(event.at) === Date.parse(at))) return
      add({ id: `route:${route.id}:${key}`, at, title: `${title} · ${routeTitle}`, detail, actor: route.riderName || 'Rider', route: route.kind })
    }

    const acceptedAt = route.acceptedAt ?? (route.remoteStatus === 'accepted' ? route.responseAt : null)
    addRouteMilestone('accepted', acceptedAt, route.remoteStatus === 'rejected' ? 'Rider response' : 'Rider accepted', route.remoteStatus === 'rejected' ? route.responseReason : '')
    if (route.remoteStatus === 'rejected' && route.responseAt && !acceptedAt) addRouteMilestone('rejected', route.responseAt, 'Rider rejected', route.responseReason)
    addRouteMilestone('arrived', route.arrivedAt, 'Rider arrived')
    addRouteMilestone('handover', route.handover?.verifiedAt, 'Customer handover confirmed', route.handover?.notes ?? '')
    addRouteMilestone('branch-offered', route.branchOfferedAt, 'Branch handover submitted')
    addRouteMilestone('branch-received', route.branchReceivedAt, 'Received at branch')
    if (!route.branchReceivedAt || Date.parse(route.completedAt ?? '') !== Date.parse(route.branchReceivedAt)) {
      addRouteMilestone('completed', route.completedAt, route.kind === 'Delivery' ? 'Delivery completed' : 'Pickup route completed')
    }
  })

  return milestones.sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
}

export function CrmTrackingDetailPage() {
  const { id } = useParams()
  const admin = useAdmin(), access = useCrmAccess(), riders = useCrmRiders()
  const order = admin.state.orders.find(row => row.id === id || row.backendId === id)

  if (!order) {
    if (admin.ordersLoading) return <CrmPanel title="Tracking details"><CrmSkeleton variant="detail" rows={6} /></CrmPanel>
    if (admin.ordersError) return <CrmPanel title="Tracking unavailable"><p className="crm-error" role="alert">{admin.ordersError}</p></CrmPanel>
    return <CrmMissing label="order" back="/crm/tracking" />
  }

  const canViewDelivery = access.can('delivery', 'view', order.branchId)
  const routes = canViewDelivery
    ? admin.state.deliveries.filter(task => task.orderId === order.id && task.branchId === order.branchId).filter(isCrmRoute)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.kind.localeCompare(b.kind))
    : []
  const milestones = milestoneTimeline(order, routes, canViewDelivery)
  const booking = riders.requestedSlot(order.id)

  return <div className="crm-tracking-detail">
    <CrmRecordHeader title={order.id} description={`${order.snapshot.customer} · ${order.snapshot.branch} · Due ${displayDate(order.dueDate)}`} back="/crm/tracking" backLabel="Tracking board" actions={<><CrmBadge status={order.status} /><Link className="crm-button crm-button-light" to={`/crm/billing/${encodeURIComponent(order.id)}`}>Invoice &amp; payments</Link></>} />
    <CrmPanel className="crm-tracking-overview" title="Live order overview" subtitle="Branch-scoped booking details and the current processing stage">
      <dl className="crm-tracking-overview-grid">
        <div><dt>Customer</dt><dd>{order.snapshot.customer}</dd></div>
        {order.snapshot.phone && <div><dt>Mobile</dt><dd><a href={`tel:${order.snapshot.phone.replace(/[^+\d]/g, '')}`}>{order.snapshot.phone}</a></dd></div>}
        <div><dt>Branch</dt><dd>{order.snapshot.branch}</dd></div>
        <div><dt>Handover</dt><dd>{order.mode}</dd></div>
        <div><dt>Order placed</dt><dd>{assignmentTime(order.createdAt)}</dd></div>
        <div><dt>{order.mode === 'Branch drop-off' ? 'Customer drop-off' : 'Requested pickup'}</dt><dd>{booking ? `${displayDate(booking.date)} · ${booking.time} IST` : 'Not recorded'}</dd></div>
      </dl>
    </CrmPanel>
    <div className="crm-tracking-detail-grid">
      <CrmPanel title="Order milestone timeline" subtitle="Recorded events are shown in IST, oldest first.">
        {milestones.length ? <ol className="crm-tracking-timeline" aria-label="Order milestone timeline">{milestones.map((milestone, index) => <li key={milestone.id} className={index === milestones.length - 1 ? 'is-latest' : ''}>
          <span className="crm-tracking-timeline-marker" aria-hidden="true">{index === milestones.length - 1 ? '•' : '✓'}</span>
          <div className="crm-tracking-timeline-content">
            <div className="crm-tracking-timeline-heading"><strong>{milestone.title}</strong>{milestone.route && <span>{milestone.route === 'Delivery' ? 'Drop' : milestone.route}</span>}</div>
            <time dateTime={milestone.at}>{assignmentTime(milestone.at)}</time>
            {milestone.detail && <p>{milestone.detail}</p>}
            {milestone.actor && <small>Recorded by {milestone.actor}</small>}
          </div>
        </li>)}</ol> : <div className="crm-tracking-empty"><strong>No milestones recorded yet.</strong><p>Order and rider events will appear here as they are recorded.</p></div>}
      </CrmPanel>
      <div className="crm-tracking-route-stack">
        {routes.length ? routes.map(route => <CrmPanel key={route.id} title={`${route.kind === 'Delivery' ? 'Drop' : route.kind} route`} subtitle={`${route.riderName || admin.state.agents.find(agent => agent.id === route.agentId && agent.branchId === order.branchId)?.name || (route.agentId ? 'Assigned rider' : 'Awaiting rider')}${route.riderPhone ? ` · ${route.riderPhone}` : ''} · ${displayDate(route.date)} · ${route.time} IST`}>
          <CrmAssignmentEssentials order={order} task={route} showBranchPhoto>{null}</CrmAssignmentEssentials>
        </CrmPanel>) : <CrmPanel title="Rider details" subtitle="Current route and handover evidence">
          <div className="crm-tracking-empty">
            {!canViewDelivery ? <><strong>Rider details are not available to this role.</strong><p>Your CRM role does not include delivery details for this branch.</p></>
              : !riders.deliveryReady && !riders.deliveryError ? <CrmSkeleton variant="detail" rows={2} />
              : riders.deliveryError ? <><strong>Rider details could not be loaded.</strong><p className="crm-tracking-board-error" role="alert">{riders.deliveryError}</p></>
              : <><strong>No rider route recorded.</strong><p>{order.mode === 'Branch drop-off' ? 'This order is handled at the branch.' : 'Route details will appear when a pickup or drop is assigned.'}</p></>}
          </div>
        </CrmPanel>}
      </div>
    </div>
  </div>
}
