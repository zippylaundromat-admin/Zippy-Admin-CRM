import { AdminSkeleton } from '@/components/admin/Primitives'
import { useEffect } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { PageHeading, Panel, DetailList, StatusBadge, EmptyState } from '@/components/admin/Primitives'
import { useCrmFinance } from '@/features/crm/payments/data/useCrmFinance'
import { registerAdminRefresh } from '@/features/admin/context/adminRefreshRegistry'
import { readableReference } from '@/features/crm/utils/references'
import { displayDate, money } from '@/utils/date'

export function PaymentDetailPage() {
  const { id } = useParams<'id'>()
  const admin = useAdmin(), finance = useCrmFinance()
  useEffect(() => registerAdminRefresh(finance.refresh), [finance.refresh])
  const payment = finance.payments.find(row => row.id === id && (admin.branchId === 'all' || row.branchId === admin.branchId))
  if (!payment) return finance.loading
    ? <AdminSkeleton variant="detail" />
    : <EmptyState as="h1" title="This payment record isn’t available." description={finance.error || 'Check the current branch scope.'} action={<AdminBackButton to="/payments">Back to payments</AdminBackButton>} />
  const customer = admin.state.customers.find(row => row.id === payment.customerId)
  const order = admin.state.orders.find(row => row.backendId === payment.orderId)
  const refunds = finance.refunds.filter(row => row.paymentId === payment.id && row.branchId === payment.branchId)
  const refunded = refunds.reduce((sum, row) => sum + row.amount, 0)
  const remaining = payment.status === 'Succeeded' ? Math.max(0, payment.amount - refunded) : 0
  return <>
    <AdminBackButton to="/payments">Back to payments</AdminBackButton>
    <PageHeading eyebrow="PAYMENT RECEIPT" title={readableReference(payment.id, 'PAY')} description={`${payment.purpose} · ${displayDate(payment.createdAt)}`} actions={<StatusBadge status={payment.status} />} />
    <div className="admin-two-column">
      <Panel title="Payment details"><DetailList items={[
        ['Customer', customer ? <Link key="customer" to={`/customers/${customer.id}`}>{customer.name}</Link> : 'Customer'],
        ['Order', order ? <Link key="order" to={`/billing/${order.id}`}>{order.id}</Link> : payment.orderId ? 'Order record unavailable' : 'Wallet top-up'],
        ['Purpose', payment.purpose], ['Amount', money(payment.amount)], ['Method', payment.method], ['Result', payment.status],
        ['Reference', readableReference(payment.reference, 'REF')], ['Refunded', money(refunded)], ['Remaining', money(remaining)],
      ]} /></Panel>
      <Panel title="Refund trail" description="Successful refunds linked to this receipt in Supabase.">
        <div className="ops-payment-list">{refunds.length ? refunds.map(row => <div key={row.id}><div><strong>{readableReference(row.id, 'RF')} · {money(row.amount)}</strong><small>{row.reason} · {displayDate(row.createdAt)} · {row.destination}</small></div></div>) : <p className="ops-muted">No successful refunds against this payment.</p>}</div>
        <div className="ops-inline-actions"><Link to={`/wallet/${payment.customerId}`} className="ops-secondary-button">Customer wallet</Link>{order && <Link to={`/billing/${order.id}`} className="ops-secondary-button">Open invoice</Link>}</div>
      </Panel>
    </div>
  </>
}
