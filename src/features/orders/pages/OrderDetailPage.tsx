import { OrderOriginSettings } from '@/features/admin/operations/ConfigurationPanels'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import {
  PageHeading,
  Panel,
  DetailList,
  StatusBadge,
  Badge,
  EmptyState,
} from '@/components/admin/Primitives'
import { AdminBackButton } from '@/components/admin/AdminBackButton'
import './orders.css'
import './order-detail.css'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { PaymentDialog } from '@/features/payments/components/PaymentDialog'
import { orderDue, refundable, invoiceStatus } from '../utils/orderPricing'
import { displayDate, money } from '@/utils/date'
export function OrderDetailPage() {
  const { id } = useParams<'id'>(),
    admin = useAdmin(),
    order = admin.state.orders.find((row) => row.id === id)
  const [pay, setPay] = useState(false),
    [cancel, setCancel] = useState(false),
    [reason, setReason] = useState(''),
    [error, setError] = useState('')
  const [showAllHistory, setShowAllHistory] = useState(false)
  if (!order)
    return (
      <EmptyState
        as="h1"
        title="This order isn’t here."
        action={<AdminBackButton to="/orders">Back to orders</AdminBackButton>}
      />
    )
  const assignments = admin.state.deliveries.filter(
    (row) => row.orderId === order.id,
  )
  return (
    <div className="admin-orders admin-order-detail">
      <AdminBackButton to="/orders">Back to orders</AdminBackButton>
      <PageHeading
        eyebrow={`${order.snapshot.branch} · ${displayDate(order.createdAt)}`}
        title={`Order ${order.id}`}
        description={`${order.snapshot.customer} · ${order.mode}`}
        actions={
          <>
            <StatusBadge status={order.status} />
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
          <small>Balance due</small>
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
                'Customer',
                <Link key="customer" to={`/customers/${order.customerId}`}>
                  {order.snapshot.customer}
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
            {!['Cancelled', 'Delivered'].includes(order.status) && (
              <Button
                variant="secondary"
                onClick={() => admin.advanceOrder(order.id)}
              >
                Advance stage
              </Button>
            )}
            {['Pending', 'In progress'].includes(order.status) && (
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
        <PaymentDialog orderId={order.id} onClose={() => setPay(false)} />
      )}
      {cancel && (
        <Dialog
          title="Cancel this order?"
          onClose={() => setCancel(false)}
          className="admin-dialog"
        >
          <form
            className="admin-dialog-body"
            onSubmit={(event) => {
              event.preventDefault()
              const result = admin.operate({
                type: 'cancelOrder',
                id: order.id,
                reason,
              })
              if (result.error) {
                setError(result.error)
                return
              }
              setCancel(false)
            }}
          >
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
              <Button variant="secondary" onClick={() => setCancel(false)}>
                Keep order
              </Button>
              <Button type="submit">Confirm cancellation</Button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  )
}
