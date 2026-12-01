import { useManagement } from '@/features/management/context/ManagementContext'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import {
  PageHeading,
  Panel,
  StatusBadge,
  EmptyState,
} from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { BrandLockup } from '@/components/ui/BrandLockup'
import { PaymentDialog } from '@/features/payments/components/PaymentDialog'
import { RefundDialog } from '@/features/payments/components/RefundDialog'
import { refundRemaining } from '@/features/payments/utils/finance'
import { orderDue, invoiceStatus } from '@/features/orders/utils/orderPricing'
import { money, displayDate } from '@/utils/date'
export function InvoicePage() {
  const management = useManagement()
  const { id } = useParams<'id'>(),
    admin = useAdmin(),
    order = admin.state.orders.find((row) => row.id === id)
  const [pay, setPay] = useState(false),
    [refundId, setRefundId] = useState<string | null>(null)
  if (!order)
    return (
      <EmptyState
        as="h1"
        title="This invoice isn’t here."
        action={<Link to="/billing">Back to billing</Link>}
      />
    )
  const payments = admin.state.payments.filter(
      (row) => row.orderId === order.id,
    ),
    refunds = admin.state.refunds.filter((row) => row.orderId === order.id)
  return (
    <>
      <Link className="admin-back-link" to="/billing">
        Back to billing
      </Link>
      <PageHeading
        eyebrow="BILLING & PAYMENT RECORD"
        title={order.invoiceNumber}
        description={`${order.snapshot.customer} · ${order.snapshot.branch}`}
        actions={
          <>
            <Link className="ops-secondary-button" to={`/orders/${order.id}`}>
              View order
            </Link>
            <Button
              variant="secondary"
              disabled={!order.invoiceIssued || order.status === 'Cancelled'}
              onClick={() => window.print()}
            >
              Print / save PDF
            </Button>
            {!order.invoiceIssued && order.status !== 'Cancelled' && (
              <Button
                onClick={() => {
                  const result = admin.operate({
                    type: 'issueInvoice',
                    id: order.id,
                  })
                  if (result.error) admin.notify(result.error)
                }}
              >
                Issue demo invoice
              </Button>
            )}
            {orderDue(order) > 0 && (
              <Button onClick={() => setPay(true)}>Record payment</Button>
            )}
          </>
        }
      />
      <article className="ops-invoice ops-print-sheet">
        <header className="ops-invoice-header">
          <div>
            <BrandLockup />
            <p>
              {order.snapshot.branch}
              <br />
              {order.snapshot.branchAddress}
            </p>
          </div>
          <div>
            <span className="ops-invoice-kicker">
              DEMO INVOICE · NOT A TAX INVOICE
            </span>
            <h2>{order.invoiceNumber}</h2>
            <StatusBadge status={invoiceStatus(order)} />
          </div>
        </header>
        <div className="ops-invoice-meta">
          <div>
            <small>BILLED TO</small>
            <strong>{order.snapshot.customer}</strong>
            <p>
              {order.snapshot.address}
              <br />
              +91 {order.snapshot.phone}
            </p>
          </div>
          <div>
            <small>ORDER DETAILS</small>
            <strong>{order.id}</strong>
            <p>
              Created {displayDate(order.createdAt)}
              <br />
              {order.invoiceIssued && (
                <>
                  Issued{' '}
                  {displayDate(
                    order.history.find(
                      (entry) => entry.title === 'Demo invoice issued',
                    )?.at ?? order.createdAt,
                  )}
                  <br />
                </>
              )}
              Due {displayDate(order.dueDate)}
              <br />
              {order.mode}
            </p>
          </div>
        </div>
        <div
          className="admin-table-scroll"
          tabIndex={0}
          role="region"
          aria-label="Invoice line items"
        >
          <table className="admin-table ops-invoice-table">
            <thead>
              <tr>
                <th>Service / item</th>
                <th>Quantity</th>
                <th>Rate</th>
                <th>Amount</th>
              </tr>
            </thead>
            <tbody>
              {order.lines.map((line) => (
                <tr key={line.itemId}>
                  <td>
                    <strong>{line.name}</strong>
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
        <dl className="ops-totals ops-invoice-totals">
          <div>
            <dt>Service subtotal</dt>
            <dd>{money(order.subtotal)}</dd>
          </div>
          <div>
            <dt>
              Discount{order.discountReason ? ` · ${order.discountReason}` : ''}
            </dt>
            <dd>−{money(order.discount)}</dd>
          </div>
          <div>
            <dt>Additional charges</dt>
            <dd>{money(order.extraCharge)}</dd>
          </div>
          <div>
            <dt>Tax</dt>
            <dd>Not configured</dd>
          </div>
          <div className="ops-grand-total">
            <dt>Invoice total</dt>
            <dd>{money(order.total)}</dd>
          </div>
          <div>
            <dt>Paid (gross)</dt>
            <dd>{money(order.paid)}</dd>
          </div>
          <div>
            <dt>Refunds recorded</dt>
            <dd>{money(order.refunded)}</dd>
          </div>
          <div className="ops-balance-total">
            <dt>Balance due</dt>
            <dd>{money(orderDue(order))}</dd>
          </div>
        </dl>
        <footer className="ops-invoice-footer">
          <p>{management.state.settings.documentNote}</p>
          {order.status === 'Cancelled'
            ? `VOID · ${order.cancellationReason}. `
            : ''}
          Fictional demo document only. Prices and customer details reflect the
          saved order snapshot. No legal tax invoice has been issued, and no
          real payment has been processed. Refunds do not create a new invoice
          balance.
        </footer>
      </article>
      <Panel
        title="Payment attempts & receipts"
        description="Failed and cancelled attempts never change the invoice balance."
      >
        <div className="ops-payment-list">
          {payments.length ? (
            payments.map((payment) => (
              <div key={payment.id}>
                <div>
                  <Link to={`/payments/${payment.id}`}>
                    <strong>{payment.id}</strong>
                  </Link>
                  <small>
                    {payment.method} · {displayDate(payment.createdAt)} ·{' '}
                    {payment.reference}
                  </small>
                </div>
                <strong>{money(payment.amount)}</strong>
                <StatusBadge status={payment.status} />
                {refundRemaining(admin.state, payment.id) > 0 && (
                  <button
                    type="button"
                    className="admin-text-button"
                    onClick={() => setRefundId(payment.id)}
                  >
                    Refund
                  </button>
                )}
              </div>
            ))
          ) : (
            <p className="ops-muted">No payments have been recorded.</p>
          )}
        </div>
      </Panel>
      <Panel
        title="Refund history"
        description="Wallet refunds are traceable in the customer ledger."
      >
        <div className="ops-payment-list">
          {refunds.length ? (
            refunds.map((refund) => (
              <div key={refund.id}>
                <div>
                  <strong>
                    {refund.id} · {refund.destination}
                  </strong>
                  <small>
                    {refund.reason} · {displayDate(refund.createdAt)}
                  </small>
                </div>
                <strong>{money(refund.amount)}</strong>
                <Link
                  to={`/payments/${refund.paymentId}`}
                  className="admin-text-button"
                >
                  Original payment
                </Link>
              </div>
            ))
          ) : (
            <p className="ops-muted">No refunds recorded.</p>
          )}
        </div>
      </Panel>
      {pay && (
        <PaymentDialog orderId={order.id} onClose={() => setPay(false)} />
      )}
      {refundId && (
        <RefundDialog paymentId={refundId} onClose={() => setRefundId(null)} />
      )}
    </>
  )
}
