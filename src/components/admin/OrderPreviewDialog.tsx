import { Link, useLocation } from 'react-router-dom'
import { orderQuantityLabel } from '@/features/orders/utils/orderPricing'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { Badge, DetailList, StatusBadge } from './Primitives'
import { displayDate, money } from '@/utils/date'
import { paths } from '@/routes/paths'
export function OrderPreviewDialog() {
  const { pathname } = useLocation()
  const compact = pathname.replace(/\/$/, '') === paths.dashboard
  const { state, orderId, closeOrder, advanceOrder, collectPayment } =
    useAdmin()
  const order = state.orders.find((row) => row.id === orderId)
  if (!order) return null
  const customer = state.customers.find((row) => row.id === order.customerId)
  const branch = state.branches.find((row) => row.id === order.branchId)
  const due =
    order.status === 'Cancelled' ? 0 : Math.max(0, order.total - order.paid)
  const details = (
    <DetailList
      items={[
        ['Customer', customer?.name ?? 'Customer unavailable'],
        ['Branch', branch?.name ?? 'Branch unavailable'],
        ['Service', `${order.serviceName} · ${orderQuantityLabel(order)}`],
        ['Handover', order.mode],
        ['Created', displayDate(order.createdAt)],
        ['Due', displayDate(order.dueDate)],
        ['Invoice total', money(order.total)],
        ['Recorded payment', money(order.paid)],
        ['Balance due', money(due)],
      ]}
    />
  )
  const actions = (
    <div className="admin-form-actions">
      <Link
        className="ops-secondary-button"
        to={`/orders/${order.id}`}
        onClick={closeOrder}
      >
        Full order details
      </Link>
      <Link
        className="ops-secondary-button"
        to={`/billing/${order.id}`}
        onClick={closeOrder}
      >
        Invoice & billing
      </Link>
      {order.status !== 'Delivered' && order.status !== 'Cancelled' && (
        <Button variant="secondary" onClick={() => advanceOrder(order.id)}>
          Advance stage
        </Button>
      )}
      {due > 0 && (
        <Button onClick={() => collectPayment(order.id)}>
          Record collection
        </Button>
      )}
      <Button variant="ghost" onClick={closeOrder}>
        Close
      </Button>
    </div>
  )
  if (compact) {
    return (
      <Dialog
        title={`Order ${order.id}`}
        onClose={closeOrder}
        className="admin-dialog dashboard-order-dialog"
      >
        <div className="dashboard-order-content">
          <StatusBadge status={order.status} />
          {details}
          <p className="dashboard-order-note">
            workspace only. No dispatch, invoice issue or money movement.
          </p>
        </div>
        {actions}
      </Dialog>
    )
  }
  return (
    <Dialog
      title={`Order ${order.id}`}
      onClose={closeOrder}
      className="admin-dialog"
    >
      <div className="admin-dialog-body">
        <div className="admin-dialog-badges">
          <StatusBadge status={order.status} />
          <Badge tone="neutral">Static order preview</Badge>
        </div>
        {details}
        <p className="admin-callout">
          changes update this workspace only. No pickup is dispatched, bill
          issued or money collected.
        </p>
        {actions}
      </div>
    </Dialog>
  )
}
