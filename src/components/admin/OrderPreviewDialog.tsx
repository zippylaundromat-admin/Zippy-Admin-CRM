import { Link } from 'react-router-dom'
import { orderQuantityLabel } from '@/features/orders/utils/orderPricing'
import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { Badge, DetailList, StatusBadge } from './Primitives'
import { displayDate, money } from '@/utils/date'
export function OrderPreviewDialog() {
  const { state, orderId, closeOrder, advanceOrder, collectPayment } =
    useAdmin()
  const order = state.orders.find((row) => row.id === orderId)
  if (!order) return null
  const customer = state.customers.find((row) => row.id === order.customerId)
  const branch = state.branches.find((row) => row.id === order.branchId)
  const due =
    order.status === 'Cancelled' ? 0 : Math.max(0, order.total - order.paid)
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
        <p className="admin-callout">
          Demo changes update this workspace only. No pickup is dispatched, bill
          issued or money collected.
        </p>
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
              Advance demo stage
            </Button>
          )}
          {due > 0 && (
            <Button onClick={() => collectPayment(order.id)}>
              Record demo collection
            </Button>
          )}
          <Button variant="ghost" onClick={closeOrder}>
            Close
          </Button>
        </div>
      </div>
    </Dialog>
  )
}
