import { useState } from 'react'
import { Link } from 'react-router-dom'
import { getSupabaseClient } from '@/lib/supabase/client'
import { useAdmin } from '@/features/admin/context/AdminContext'
import type { AdminOrder, DeliveryTask } from '@/types/admin'
import { CrmBadge } from '../../components/CrmPrimitives'
import { Dialog } from '../../components/CrmDialog'
import { useCrmAccess } from '../../access/CrmAccessContext'
import { useCrmRiders } from '../../delivery/CrmRiderProvider'
import { assignmentTime } from '../../delivery/pages/CrmAssignmentDetails'
import type { CrmRoute } from '../../delivery/crmDeliveryRepository'
import { isActiveCrmOrder, useCrmOrderLive } from '../data/useCrmOrderLive'
import { money } from '@/utils/date'
import { invoiceStatus, orderDue } from '@/features/orders/utils/orderPricing'
import { canCancelCrmOrder, CrmOrderReviewDialog, CrmStatusDialog, nextProcessingAction } from './CrmStatusDialog'
import './crm-order-summary.css'

const orderLabels: Record<string, string> = {
  placed: 'Order placed', confirmed: 'Accepted', scheduled: 'Accepted', rejected: 'Rejected',
  picked_up: 'Picked up', received: 'Received at branch', cleaning: 'Cleaning',
  quality_check: 'Quality check', ready: 'Ready', out_for_delivery: 'Out for delivery',
  delivered: 'Delivered', cancelled: 'Cancelled',
}
const routeLabels: Record<string, string> = {
  pending: 'Awaiting acceptance', accepted: 'Accepted', on_the_way: 'On the way', arrived: 'Arrived',
  customer_handover: 'Customer handover confirmed', branch_received: 'Received at branch',
  completed: 'Completed', cancelled: 'Cancelled', rejected: 'Rejected', failed: 'Failed', rescheduled: 'Rescheduled',
}
const activeRoute = (route: CrmRoute) => route.status === 'Scheduled' || route.status === 'On route'
const realRoute = (route: DeliveryTask): route is CrmRoute => !!route.backendId && 'remoteStatus' in route
const phoneLink = (phone: string) => `tel:${phone.replace(/[^+\d]/g, '')}`
function paymentStatus(order: AdminOrder) {
  if (order.status === 'Cancelled') return 'Voided'
  if (order.refunded > 0) return orderDue(order) === 0 ? 'Refunded' : 'Partially refunded'
  if (orderDue(order) === 0 && order.total > 0) return 'Paid'
  return order.paid > 0 ? 'Partially paid' : 'Unpaid'
}

function Timestamp({ label, value }: { label: string; value?: string | null | undefined }) {
  return value ? <div><dt>{label}</dt><dd>{assignmentTime(value)}</dd></div> : null
}

export function CrmOrderSummary({ order, tracking = false, showFinancials = false, onCollect }: { order: AdminOrder; tracking?: boolean; showFinancials?: boolean; onCollect?: () => void }) {
  const admin = useAdmin()
  const access = useCrmAccess()
  const { deliveryReady } = useCrmRiders()
  const active = isActiveCrmOrder(order)
  const canViewRoutes = access.can('delivery', 'view', order.branchId)
  useCrmOrderLive(active && !!order.backendId, order.backendId)
  const [stageAction, setStageAction] = useState<'advance' | 'cancel' | null>(null)
  const [reviewAction, setReviewAction] = useState<'accept' | 'reject' | null>(null)
  const [loadingPhoto, setLoadingPhoto] = useState('')
  const [photo, setPhoto] = useState<{ title: string; url: string; capturedAt: string | null }>()
  const [photoError, setPhotoError] = useState('')
  const routes = admin.state.deliveries.filter(route => route.orderId === order.id && route.branchId === order.branchId).filter(realRoute)
  const status = order.processingStatus ?? ''
  const latest = [...order.history].reverse().find(event => event.status === status)
  const primaryRoutes = (['Pickup', 'Delivery'] as const).flatMap(kind => {
    const candidates = routes.filter(route => route.kind === kind).sort((a, b) => b.attempt - a.attempt || b.startsAt.localeCompare(a.startsAt))
    const route = (active ? candidates.find(activeRoute) : undefined)
      ?? candidates.find(item => item.status === 'Completed')
      ?? candidates.find(item => active || !!item.agentId)
    return route ? [route] : []
  })
  const nextKind = status === 'ready' || status === 'out_for_delivery' ? 'Delivery' : 'Pickup'
  const processAction = nextProcessingAction(order)
  const canManageOrders = active && access.can('orders', 'manage', order.branchId)
  const reviewAvailable = canManageOrders && order.sourceApplication !== 'partner' && ['placed', 'confirmed', 'scheduled'].includes(status)
  const canOpenAssignments = active && order.mode === 'Pickup & delivery' && deliveryReady && access.can('delivery', 'view', order.branchId)
  const routeForNextStage = routes.some(route => route.kind === nextKind && (activeRoute(route) || route.status === 'Completed'))
  const stageLabel = orderLabels[status] ?? order.status
  const finalTime = latest?.at ?? (order.status === 'Delivered' ? primaryRoutes.find(route => route.kind === 'Delivery')?.completedAt : undefined)

  async function showPhoto(route: CrmRoute, id: string, title: string, purpose: 'pickup_photo' | 'order_evidence') {
    setPhotoError('')
    setLoadingPhoto(id)
    try {
      const client = getSupabaseClient()
      const { data: evidence, error } = await client.from('order_attachments')
        .select('storage_path,captured_at').eq('id', id).eq('fulfillment_id', route.backendId!)
        .eq('purpose', purpose).in('status', ['approved', 'retained']).single()
      if (error || !evidence) throw new Error('Evidence unavailable')
      const result = await client.storage.from('order-evidence').createSignedUrl(evidence.storage_path, 60)
      if (result.error || !result.data) throw new Error('Evidence unavailable')
      setPhoto({ title, url: result.data.signedUrl, capturedAt: evidence.captured_at })
    } catch {
      setPhotoError('Unable to open this handover photo.')
    } finally {
      setLoadingPhoto('')
    }
  }

  return <div className="crm-form crm-order-summary">
    <div className="crm-order-popup-heading">
      <div className="crm-customer-summary">
        <span aria-hidden="true">{order.snapshot.customer.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('')}</span>
        <div><h3>{order.snapshot.recipient || order.snapshot.customer}</h3>{order.snapshot.phone && <a href={phoneLink(order.snapshot.phone)}>{order.snapshot.phone}</a>}</div>
      </div>
      <CrmBadge status={stageLabel} />
    </div>
    <dl className="crm-details">
      <div><dt>Order total</dt><dd><strong>{money(order.total)}</strong></dd></div>
      <div><dt>Branch</dt><dd>{order.snapshot.branch}</dd></div>
      <div><dt>Source</dt><dd>{order.sourceApplication === 'partner' ? `Rider Booking${order.creatorName ? ` – Created by ${order.creatorName}` : ''}` : order.sourceApplication === 'customer' || order.sourceApplication === 'website' ? 'Customer App' : 'Counter'}</dd></div>
      <div><dt>Handover</dt><dd>{order.mode}</dd></div>
      {order.mode === 'Pickup & delivery' && (order.snapshot.pickupAddress || order.snapshot.address) &&
        <div><dt>Pickup address</dt><dd>{order.snapshot.pickupAddress || order.snapshot.address}</dd></div>}
      {order.mode === 'Pickup & delivery' && (order.snapshot.deliveryAddress || order.snapshot.address) &&
        <div><dt>Delivery address</dt><dd>{order.snapshot.deliveryAddress || order.snapshot.address}</dd></div>}
      {order.mode === 'Branch drop-off' && order.snapshot.branchAddress &&
        <div><dt>Branch address</dt><dd>{order.snapshot.branchAddress}</dd></div>}
      <Timestamp label="Order placed" value={order.createdAt} />
      {active && latest?.at && latest.at !== order.createdAt && <Timestamp label="Status updated" value={latest.at} />}
      {!active && <Timestamp label={order.status === 'Delivered' ? 'Delivered' : 'Cancelled'} value={finalTime} />}
      {order.status === 'Cancelled' && order.cancellationReason && <div><dt>Reason</dt><dd>{order.cancellationReason}</dd></div>}
      {order.status === 'Rejected' && order.rejectionReason && <div><dt>Rejection reason</dt><dd>{order.rejectionReason}</dd></div>}
    </dl>
    {showFinancials && <section className="crm-order-financial-card" aria-label="Order price and payment status">
      <header><h3>Price &amp; payment</h3><CrmBadge status={invoiceStatus(order)} /></header>
      <dl className="crm-details">
        <div><dt>Payment status</dt><dd>{paymentStatus(order)}</dd></div>
        <div><dt>Subtotal</dt><dd>{money(order.subtotal)}</dd></div>
        <div><dt>Discount</dt><dd>−{money(order.discount)}</dd></div>
        <div><dt>Extra charges</dt><dd>{money(order.extraCharge)}</dd></div>
        <div><dt>Order total</dt><dd><strong>{money(order.total)}</strong></dd></div>
        <div><dt>Payments recorded</dt><dd>{money(order.paid)}</dd></div>
        <div><dt>Wallet used</dt><dd>{money(order.walletUsed ?? 0)}</dd></div>
        <div><dt>Remaining wallet balance</dt><dd>{money(order.walletBalance ?? 0)}</dd></div>
        <div><dt>Refunded</dt><dd>{money(order.refunded)}</dd></div>
        <div><dt>Payable amount</dt><dd><strong>{money(orderDue(order))}</strong></dd></div>
      </dl>
      {access.can('billing', 'view', order.branchId) && <Link className="crm-text-button" to={`/crm/billing/${encodeURIComponent(order.id)}`}>View invoice &amp; payment records</Link>}
      {onCollect && orderDue(order) > 0 && order.status !== 'Cancelled' && access.can('payments', 'manage', order.branchId) && <button type="button" className="crm-button" onClick={onCollect}>Record collection</button>}
    </section>}
    {primaryRoutes.map(route => {
      const rider = admin.state.agents.find(row => row.id === route.agentId && row.branchId === order.branchId)
      const riderName = route.riderName || rider?.name
      const riderPhone = route.riderPhone || rider?.phone
      const started = [...order.history].reverse().find(event => event.fulfillmentId === route.backendId && event.eventType === 'fulfillment_start')?.at
      const evidence = [
        { id: route.handoverPhotoId, title: route.kind === 'Pickup' ? 'Pickup handover photo' : 'Delivery handover photo', purpose: route.kind === 'Pickup' ? 'pickup_photo' as const : 'order_evidence' as const },
        { id: route.branchPhotoId, title: 'Branch handover photo', purpose: 'pickup_photo' as const },
      ]
      return <section key={route.id} className="crm-assigned-rider-card crm-order-route-summary" aria-label={route.kind}>
        <div className="crm-order-popup-heading"><strong>{route.kind}</strong>
          <CrmBadge status={!route.agentId && route.remoteStatus === 'pending' ? 'Awaiting rider' : routeLabels[route.remoteStatus] ?? route.status} />
        </div>
        <dl className="crm-details">
          {riderName && <div><dt>Assigned rider</dt><dd>{riderName}{riderPhone && <a href={phoneLink(riderPhone)}>{riderPhone}</a>}</dd></div>}
          {route.agentId && !riderName && <div><dt>Assigned rider</dt><dd>Rider details unavailable</dd></div>}
          <Timestamp label="Scheduled start" value={route.startsAt} />
          <Timestamp label="Scheduled end" value={route.endsAt} />
          <Timestamp label="Accepted" value={route.acceptedAt} />
          <Timestamp label="Trip started" value={started} />
          <Timestamp label="Arrived" value={route.arrivedAt} />
          <Timestamp label="Customer handover" value={route.handover?.verifiedAt} />
          <Timestamp label="Branch handover submitted" value={route.branchOfferedAt} />
          {route.branchReceivedAt
            ? <Timestamp label="Branch received" value={route.branchReceivedAt} />
            : <Timestamp label="Route completed" value={route.completedAt} />}
        </dl>
        {evidence.some(item => item.id) && <div className="crm-operation-actions">
          {evidence.map(({ id, title, purpose }) => id && <button key={id} type="button" disabled={!!loadingPhoto}
            onClick={() => void showPhoto(route, id, title, purpose)}>{loadingPhoto === id ? 'Opening photo…' : title}</button>)}
        </div>}
      </section>
    })}
    {active && canViewRoutes && deliveryReady && order.mode === 'Pickup & delivery' && !primaryRoutes.length && <p>Awaiting rider assignment</p>}
    {active && !tracking && <div className="crm-operation-actions">
      <Link className="crm-text-button" to={`/crm/tracking/${encodeURIComponent(order.id)}`}>Tracking</Link>
      {reviewAvailable && <>
        <button type="button" className="crm-button crm-button-success" disabled={status !== 'placed'} onClick={() => setReviewAction('accept')}>Accept</button>
        <button type="button" className="crm-button crm-button-danger" onClick={() => setReviewAction('reject')}>Reject</button>
      </>}
      {canOpenAssignments && status === 'confirmed' && !routeForNextStage && <Link className="crm-button crm-button-blue" to={`/crm/delivery?order=${encodeURIComponent(order.id)}`}>Send to Rider</Link>}
      {canManageOrders && processAction && <button type="button" className="crm-button" onClick={() => setStageAction('advance')}>{processAction.label}</button>}
      {!reviewAvailable && canManageOrders && canCancelCrmOrder(order) && <button type="button" className="crm-button crm-button-light" onClick={() => setStageAction('cancel')}>Cancel order</button>}
    </div>}
    {photoError && <p className="crm-error" role="alert">{photoError}</p>}
    {photo && <Dialog title={photo.title} className="crm-proof-dialog" onClose={() => setPhoto(undefined)}>
      <figure className="crm-proof-preview"><img src={photo.url} alt={photo.title} />
        {photo.capturedAt && <figcaption>{assignmentTime(photo.capturedAt)}</figcaption>}</figure>
    </Dialog>}
    {stageAction && <CrmStatusDialog order={order} action={stageAction} onClose={() => setStageAction(null)} />}
    {reviewAction && <CrmOrderReviewDialog order={order} action={reviewAction} onClose={() => setReviewAction(null)} />}
  </div>
}
