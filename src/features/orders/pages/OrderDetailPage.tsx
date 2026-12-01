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
import { Dialog } from '@/components/ui/Dialog'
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
  if (!order)
    return (
      <EmptyState
        as="h1"
        title="This order isn’t here."
        action={<Link to="/orders">Back to orders</Link>}
      />
    )
  const assignments = admin.state.deliveries.filter(
    (row) => row.orderId === order.id,
  )
  return (
    <>
      <Link className="admin-back-link" to="/orders">
        Back to orders
      </Link>
      <PageHeading
        eyebrow={`${order.snapshot.branch} · ${displayDate(order.createdAt)}`}
        title={`Order ${order.id}`}
        description={`${order.snapshot.customer} · ${order.mode}`}
        actions={
          <>
            <StatusBadge status={order.status} />
            <Link
              className="ops-secondary-button"
              to={`/orders/${order.id}/tags`}
            >
              Bag &amp; item tags
            </Link>
            <Link className="ops-primary-button" to={`/billing/${order.id}`}>
              Invoice &amp; billing
            </Link>
          </>
        }
      />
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
          title="Care, captured clearly"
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
                  <th>Service</th>
                  <th>Quantity</th>
                  <th>Saved rate</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {order.lines.map((line) => (
                  <tr key={line.itemId}>
                    <td>
                      {line.name}
                      <small className="ops-table-subtext">{line.code}</small>
                    </td>
                    <td>
                      {line.quantity} {line.unit}
                    </td>
                    <td>{money(line.rate)}</td>
                    <td>{money(line.amount)}</td>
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
        <Panel title="Customer & handling">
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
                Advance demo stage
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
        <Panel
          title="The care journey"
          description="Each operation records a local audit event."
        >
          <ol className="ops-timeline">
            {[...order.history].reverse().map((event) => (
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
        </Panel>
        <Panel
          title="Pickup & delivery"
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
                ? 'Customer drops off and collects at the branch. No rider is needed.'
                : 'No assignment yet. Use Delivery Operations to plan a pickup or delivery.'}
            </p>
          )}
        </Panel>
      </div>
      {pay && (
        <PaymentDialog orderId={order.id} onClose={() => setPay(false)} />
      )}
      {cancel && (
        <Dialog
          title="Cancel this demo order?"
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
              Cancellation reason
              <textarea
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
    </>
  )
}
