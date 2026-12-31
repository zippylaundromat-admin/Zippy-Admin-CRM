import { OrderOriginSettings } from '@/features/admin/operations/ConfigurationPanels'
import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import {
  PageHeading,
  Panel,
  DetailList,
  StatusBadge,
  Badge,
  EmptyState,
  AdminSkeleton,
} from '@/components/admin/Primitives'
import { AdminBackButton } from '@/components/admin/AdminBackButton'
import './orders.css'
import './order-detail.css'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { AdminOrderPaymentDialog } from '../components/AdminOrderPaymentDialog'
import { updateCrmOrderProcessing } from '../data/ordersRepository'
import { orderDue, refundable, invoiceStatus } from '../utils/orderPricing'
import { displayDate, money } from '@/utils/date'
type AdminOrderAction = 'confirm' | 'receive' | 'start_cleaning' | 'quality_check' | 'ready' | 'complete_counter'

function nextAdminOrderAction(order: { processingStatus?: string; mode: string }): { action: AdminOrderAction; label: string } | null {
  switch (order.processingStatus) {
    case 'placed': return { action: 'confirm', label: 'Accept order' }
    case 'confirmed': return order.mode === 'Branch drop-off' ? { action: 'receive', label: 'Confirm receipt' } : null
    case 'received': return { action: 'start_cleaning', label: 'Start processing' }
    case 'cleaning': return { action: 'quality_check', label: 'Complete quality check' }
    case 'quality_check': return { action: 'ready', label: 'Mark ready' }
    case 'ready': return order.mode === 'Branch drop-off' ? { action: 'complete_counter', label: 'Confirm handover' } : null
    default: return null
  }
}

export function OrderDetailPage() {
  const { id } = useParams<'id'>(),
    admin = useAdmin(),
    order = admin.state.orders.find((row) => row.id === id)
  const [pay, setPay] = useState(false),
    [cancel, setCancel] = useState(false),
    [reason, setReason] = useState(''),
    [error, setError] = useState(''),
    [cancelSaving, setCancelSaving] = useState(false)
  const [showAllHistory, setShowAllHistory] = useState(false)
  const [advance, setAdvance] = useState(false)
  const [advanceError, setAdvanceError] = useState('')
  const [advanceSaving, setAdvanceSaving] = useState(false)
  const [handoverConfirmed, setHandoverConfirmed] = useState(false)
  if (!order && admin.ordersLoading) return <Panel title="Order details"><AdminSkeleton variant="detail" rows={6} /></Panel>
  if (!order)
    return (
      <EmptyState
        as="h1"
        title="This order isn’t here."
        description={admin.ordersError || 'Refresh the order list or return to all orders.'}
        action={admin.ordersError
          ? <Button onClick={() => void admin.refreshOrders()}>Retry</Button>
          : <AdminBackButton to="/orders">Back to orders</AdminBackButton>}
      />
    )
  const assignments = admin.state.deliveries.filter(
    (row) => row.orderId === order.id,
  )
  const nextAction = nextAdminOrderAction(order)
  const currentOrder = order

  async function saveNextAction(event: FormEvent) {
    event.preventDefault()
    if (advanceSaving || !nextAction || !currentOrder.backendId) return
    if (nextAction.action === 'complete_counter' && !handoverConfirmed) {
      setAdvanceError('Confirm the customer handover before completing this order.')
      return
    }
    setAdvanceSaving(true)
    setAdvanceError('')
    try {
      await updateCrmOrderProcessing({
        orderId: currentOrder.backendId,
        expectedVersion: currentOrder.version ?? 1,
        action: nextAction.action,
        ...(nextAction.action === 'complete_counter' ? { counterHandoverConfirmed: true } : {}),
      })
      const refreshed = await admin.refreshOrders()
      admin.notify(refreshed
        ? `${nextAction.label} saved.`
        : `${nextAction.label} saved. Refresh the order book to load the latest details.`)
      setAdvance(false)
      setHandoverConfirmed(false)
    } catch (problem) {
      setAdvanceError(problem instanceof Error ? problem.message : 'Unable to save this order stage. Refresh and try again.')
    } finally {
      setAdvanceSaving(false)
    }
  }
  return (
    <div className="admin-orders admin-order-detail">
      <AdminBackButton to="/orders">Back to orders</AdminBackButton>
      <PageHeading
        eyebrow={`${order.snapshot.branch} · ${displayDate(order.createdAt)}`}
        title={`Order ${order.id}`}
        description={`${order.snapshot.recipient || order.snapshot.customer} · ${order.mode}${order.sourceApplication === 'partner' ? ` · Rider Booking${order.creatorName ? ` – Created by ${order.creatorName}` : ''}` : ''}`}
        actions={
          <>
            <StatusBadge status={order.processingStatus === 'confirmed' ? 'Accepted' : order.status} />
            <Link className="ops-primary-button" to={`/billing/${order.id}`}>
              Invoice &amp; billing
            </Link>
          </>
        }
      />
      <OrderOriginSettings key={order.id} order={order} index={admin.state.orders.findIndex(row => row.id === order.id)} />
      <div className="ops-status-strip">
        <span>
          <small>Total</small>
          <strong>{money(order.total)}</strong>
        </span>
        <span>
          <small>Paid (gross)</small>
          <strong>{money(order.paid)}</strong>
        </span>
        <span>
          <small>Wallet used</small>
          <strong>{money(order.walletUsed ?? 0)}</strong>
        </span>
        <span>
          <small>Wallet balance</small>
          <strong>{money(order.walletBalance ?? 0)}</strong>
        </span>
        <span>
          <small>Payable amount</small>
          <strong className="admin-amount-due">{money(orderDue(order))}</strong>
        </span>
        <span>
          <small>Refunded</small>
          <strong>{money(order.refunded)}</strong>
        </span>
        <span>
          <small>Invoice</small>
          <StatusBadge status={invoiceStatus(order)} />
        </span>
      </div>
      {order.status === 'Cancelled' && (
        <p className="admin-callout ops-cancel-callout">
          Cancelled: {order.cancellationReason}.{' '}
          {refundable(order) > 0
            ? `${money(refundable(order))} remains refundable. Open Billing to choose the original payment and record a refund.`
            : 'No refundable payment balance remains.'}
        </p>
      )}
      <div className="admin-two-column">
        <Panel
          title="Services"
          className="order-detail-services"
          action={<Badge>{order.lines.length} service lines</Badge>}
        >
          <div
            className="admin-table-scroll"
            role="region"
            tabIndex={0}
            aria-label="Order service lines"
          >
            <table className="admin-table ops-line-table">
              <thead>
                <tr>
                  <th scope="col">Service</th>
                  <th scope="col">Quantity</th>
                  <th scope="col">Saved rate</th>
                  <th scope="col">Amount</th>
                </tr>
              </thead>
              <tbody>
                {order.lines.map((line) => (
                  <tr key={line.itemId}>
                    <td>
                      {line.name}
                      <small className="ops-table-subtext">{line.code}</small>
                    </td>
                    <td data-label="Quantity">
                      {line.quantity} {line.unit}
                    </td>
                    <td data-label="Saved rate">{money(line.rate)}</td>
                    <td data-label="Amount">{money(line.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <dl className="ops-totals ops-padded">
            <div>
              <dt>Subtotal</dt>
              <dd>{money(order.subtotal)}</dd>
            </div>
            <div>
              <dt>
                Discount
                {order.discountReason ? ` · ${order.discountReason}` : ''}
              </dt>
              <dd>−{money(order.discount)}</dd>
            </div>
            <div>
              <dt>Additional charges</dt>
              <dd>{money(order.extraCharge)}</dd>
            </div>
            <div>
              <dt>Tax</dt>
              <dd>{money(order.tax ?? 0)}</dd>
            </div>
            <div className="ops-grand-total">
              <dt>Total</dt>
              <dd>{money(order.total)}</dd>
            </div>
          </dl>
        </Panel>
        <Panel title="Customer & handling" className="order-detail-customer">
          <DetailList
            items={[
              [
                'Booking recipient',
                <Link key="customer" to={`/customers/${order.customerId}`}>
                  {order.snapshot.recipient || order.snapshot.customer}
                </Link>,
              ],
              ['Mobile', order.snapshot.phone],
              ['Address', order.snapshot.address],
              ['Branch', order.snapshot.branch],
              ['Due date', displayDate(order.dueDate)],
              ['Bags', order.bagCount],
              ['Care notes', order.notes || 'No additional notes'],
            ]}
          />
          <div className="ops-inline-actions">
            {orderDue(order) > 0 && (
              <Button onClick={() => setPay(true)}>Record payment</Button>
            )}
            {nextAction && order.backendId && (
              <Button
                variant="secondary"
                onClick={() => { setAdvanceError(''); setAdvance(true) }}
              >
                {nextAction.label}
              </Button>
            )}
            {(order.backendId
              ? ['placed', 'confirmed', 'scheduled'].includes(order.processingStatus ?? '')
              : ['Pending', 'In progress'].includes(order.status)) && (
              <Button variant="ghost" onClick={() => setCancel(true)}>
                Cancel order
              </Button>
            )}
          </div>
        </Panel>
      </div>
      <div className="admin-two-column">
        <Panel title="Order history" className="order-detail-history">
          <ol className="ops-timeline">
            {[...order.history].reverse().slice(0, showAllHistory ? undefined : 3).map((event) => (
              <li key={event.id}>
                <span />
                <div>
                  <strong>{event.title}</strong>
                  <p>{event.detail}</p>
                  <small>
                    {displayDate(event.at)} · {event.actor}
                  </small>
                </div>
              </li>
            ))}
          </ol>
          {order.history.length > 3 && (
            <button
              type="button"
              className="admin-text-button orders-history-toggle"
              aria-expanded={showAllHistory}
              onClick={() => setShowAllHistory(!showAllHistory)}
            >
              {showAllHistory ? 'Show less' : `View all ${order.history.length} events`}
            </button>
          )}
        </Panel>
        <Panel
          title="Pickup & delivery"
          className="order-detail-delivery"
          action={
            order.mode === 'Pickup & delivery' ? (
              <Link
                className="admin-text-button"
                to={`/delivery?order=${order.id}`}
                onClick={() => admin.setBranchId(order.branchId)}
              >
                Manage assignments
              </Link>
            ) : undefined
          }
        >
          {assignments.length ? (
            <div className="ops-assignment-list">
              {assignments.map((task) => (
                <Link key={task.id} to={`/delivery/${task.id}`}>
                  <div>
                    <strong>
                      {task.id} · {task.kind}
                    </strong>
                    <small>
                      {
                        admin.state.agents.find(
                          (agent) => agent.id === task.agentId,
                        )?.name
                      }{' '}
                      · {displayDate(task.date, true)}
                    </small>
                  </div>
                  <StatusBadge status={task.status} />
                </Link>
              ))}
            </div>
          ) : (
            <p className="ops-padded ops-muted">
              {order.mode === 'Branch drop-off'
                ? 'Drop-off and collection at branch.'
                : 'No assignments yet.'}
            </p>
          )}
        </Panel>
      </div>
      {pay && (
        <AdminOrderPaymentDialog order={order} onClose={() => setPay(false)} />
      )}
      {advance && nextAction && (
        <Dialog title={nextAction.label} onClose={() => { if (!advanceSaving) { setAdvance(false); setHandoverConfirmed(false) } }} className="admin-dialog">
          <form className="admin-dialog-body" onSubmit={event => void saveNextAction(event)}>
            <p>{order.orderNumber || order.id} · {order.snapshot.customer}</p>
            <p className="admin-callout">Current stage: {order.processingStatus?.replace(/_/g, ' ') || order.status}. This update uses the existing Supabase order workflow.</p>
            {nextAction.action === 'complete_counter' && <label className="admin-check-row"><input type="checkbox" required checked={handoverConfirmed} disabled={advanceSaving} onChange={event => setHandoverConfirmed(event.target.checked)} /><span>{orderDue(order) > 0 ? `I confirm customer handover with ${money(orderDue(order))} still outstanding.` : 'I confirm the customer handover.'}</span></label>}
            {advanceError && <p role="alert" className="admin-form-error">{advanceError}</p>}
            <div className="admin-form-actions"><Button variant="secondary" disabled={advanceSaving} onClick={() => setAdvance(false)}>Cancel</Button><Button type="submit" disabled={advanceSaving || (nextAction.action === 'complete_counter' && !handoverConfirmed)}>{advanceSaving ? 'Saving…' : 'Confirm update'}</Button></div>
          </form>
        </Dialog>
      )}
      {cancel && (
        <Dialog
          title="Cancel this order?"
          onClose={() => setCancel(false)}
          className="admin-dialog"
        >
          <form className="admin-dialog-body" onSubmit={async (event) => {
            event.preventDefault()
            if (cancelSaving) return
            const cancellationReason = reason.trim()
            if (cancellationReason.length < 3) {
              setError('Enter a cancellation reason of at least 3 characters.')
              return
            }
            setCancelSaving(true)
            setError('')
            try {
              if (order.backendId) {
                await updateCrmOrderProcessing({
                  orderId: order.backendId,
                  expectedVersion: order.version ?? 1,
                  action: 'cancel',
                  reason: cancellationReason,
                })
                const refreshed = await admin.refreshOrders()
                admin.notify(refreshed
                  ? 'Order cancelled. Recorded payments remain in history; any refund must be recorded separately in Billing.'
                  : 'Order cancelled. Refresh the order book to load the latest details.')
              } else {
                const result = admin.operate({
                  type: 'cancelOrder',
                  id: order.id,
                  reason: cancellationReason,
                })
                if (result.error) throw new Error(result.error)
              }
              setReason('')
              setCancel(false)
            } catch (problem) {
              setError(problem instanceof Error ? problem.message : 'Unable to cancel this order. Refresh and try again.')
            } finally {
              setCancelSaving(false)
            }
          }}>
            <label className="admin-field">
              <span>Cancellation reason</span>
              <textarea
                rows={3}
                autoFocus
                required
                minLength={3}
                maxLength={300}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
            <p className="admin-callout">
              Active assignments will be cancelled. Payments are not refunded
              automatically; record any refund explicitly in Billing.
            </p>
            {error && (
              <p className="admin-form-error" role="alert">
                {error}
              </p>
            )}
            <div className="admin-form-actions">
              <Button variant="secondary" disabled={cancelSaving} onClick={() => setCancel(false)}>
                Keep order
              </Button>
              <Button type="submit" disabled={cancelSaving}>
                {cancelSaving ? 'Cancelling…' : 'Confirm cancellation'}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  )
}
