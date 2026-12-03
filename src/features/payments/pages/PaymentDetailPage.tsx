import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import {
  PageHeading,
  Panel,
  DetailList,
  StatusBadge,
  EmptyState,
} from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { RefundDialog } from '../components/RefundDialog'
import { refundRemaining } from '../utils/finance'
import { displayDate, money } from '@/utils/date'
export function PaymentDetailPage() {
  const { id } = useParams<'id'>(),
    admin = useAdmin(),
    payment = admin.state.payments.find((row) => row.id === id),
    [refund, setRefund] = useState(false)
  if (!payment)
    return (
      <EmptyState
        as="h1"
        title="This payment record isn’t here."
        action={<AdminBackButton to="/payments">Back to payments</AdminBackButton>}
      />
    )
  const customer = admin.state.customers.find(
      (row) => row.id === payment.customerId,
    ),
    refunds = admin.state.refunds.filter((row) => row.paymentId === payment.id)
  return (
    <>
      <AdminBackButton to="/payments">
        Back to payments
      </AdminBackButton>
      <PageHeading
        eyebrow="PAYMENT RECEIPT"
        title={payment.id}
        description={`${payment.purpose} · ${displayDate(payment.createdAt)}`}
        actions={
          <>
            <StatusBadge status={payment.status} />
            {refundRemaining(admin.state, payment.id) > 0 && (
              <Button onClick={() => setRefund(true)}>Record refund</Button>
            )}
          </>
        }
      />
      <div className="admin-two-column">
        <Panel title="Payment details">
          <DetailList
            items={[
              [
                'Customer',
                <Link key="customer" to={`/customers/${payment.customerId}`}>
                  {customer?.name}
                </Link>,
              ],
              [
                'Order',
                payment.orderId ? (
                  <Link to={`/orders/${payment.orderId}`}>
                    {payment.orderId}
                  </Link>
                ) : (
                  'Wallet top-up'
                ),
              ],
              ['Purpose', payment.purpose],
              ['Attempted amount', money(payment.amount)],
              ['Method', payment.method],
              ['Result', payment.status],
              ['Reference', payment.reference],
              [
                'Refundable remaining',
                money(refundRemaining(admin.state, payment.id)),
              ],
            ]}
          />
          <p className="admin-callout">
            {payment.status === 'Succeeded'
              ? 'Successful local recording. No gateway was contacted.'
              : 'This unsuccessful attempt did not change the order or wallet balance.'}
          </p>
        </Panel>
        <Panel
          title="Refund trail"
          description="Amounts are capped against this original successful order payment."
        >
          <div className="ops-payment-list">
            {refunds.length ? (
              refunds.map((row) => (
                <div key={row.id}>
                  <div>
                    <strong>
                      {row.id} · {money(row.amount)}
                    </strong>
                    <small>{row.reason}</small>
                    <small>
                      {displayDate(row.createdAt)} · {row.destination}
                    </small>
                  </div>
                </div>
              ))
            ) : (
              <p className="ops-muted">No refunds against this payment.</p>
            )}
          </div>
          <div className="ops-inline-actions">
            <Link
              to={`/wallet/${payment.customerId}`}
              className="ops-secondary-button"
            >
              Customer wallet
            </Link>
            {payment.orderId && (
              <Link
                to={`/billing/${payment.orderId}`}
                className="ops-secondary-button"
              >
                Open invoice
              </Link>
            )}
          </div>
        </Panel>
      </div>
      {refund && (
        <RefundDialog paymentId={payment.id} onClose={() => setRefund(false)} />
      )}
    </>
  )
}
