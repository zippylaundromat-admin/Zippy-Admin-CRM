import { orderOrigin, useOperationsRevision } from '@/features/admin/operations/store'
import { Link } from 'react-router-dom'
import type { AdminOrder } from '@/types/admin'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { StatusBadge } from '@/components/admin/Primitives'
import { displayDate, money } from '@/utils/date'
import {
  invoiceStatus,
  orderDue,
  orderQuantityLabel,
} from '../utils/orderPricing'
export function OrderTable({
  orders,
  label = 'Orders',
}: {
  orders: AdminOrder[]
  label?: string
}) {
  useOperationsRevision()
  const admin = useAdmin()
  const columns: Column<AdminOrder>[] = [
    {
      key: 'id',
      label: 'Order',
      sortValue: (row) => row.id,
      render: (row) => (
        <Link className="admin-record-link" to={`/orders/${row.id}`}>
          <strong>{row.id}</strong>
          <small>{row.snapshot.branch}</small>
        </Link>
      ),
    },
    {
      key: 'customer',
      label: 'Customer & care',
      render: (row) => (
        <span className="admin-cell-stack">
          <Link to={`/customers/${row.customerId}`}>
            <strong>{row.snapshot.recipient || row.snapshot.customer}</strong>
          </Link>
          <small>{row.serviceName} · {orderQuantityLabel(row)}</small>
          <small>{row.mode}</small>
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => { const origin = orderOrigin(row.id, admin.state.orders.indexOf(row), row.status, row); return <span className="admin-cell-stack"><StatusBadge status={row.processingStatus === 'confirmed' ? 'Accepted' : row.status} /><small>{origin.source}{origin.partner ? ` – ${origin.partner}` : ''} · {origin.confirmation}</small></span> },
    },
    {
      key: 'date',
      label: 'Due',
      sortValue: (row) => row.dueDate,
      render: (row) => displayDate(row.dueDate, true),
    },
    {
      key: 'total',
      label: 'Total / due',
      sortValue: (row) => row.total,
      render: (row) => (
        <span className="admin-cell-stack">
          <strong>{money(row.total)}</strong>
          <small className={orderDue(row) ? 'admin-amount-due' : ''}>
            {money(orderDue(row))} due
          </small>
        </span>
      ),
    },
    {
      key: 'billing',
      label: 'Invoice',
      render: (row) => (
        <Link to={`/billing/${row.id}`}>
          <StatusBadge status={invoiceStatus(row)} />
        </Link>
      ),
    },
    {
      key: 'actions',
      label: 'Details',
      render: (row) => (
        <span className="orders-row-actions">
          <button type="button" className="admin-text-button" onClick={() => admin.openOrder(row.id)}>
            Quick view
          </button>
          <Link className="admin-text-button" to={`/orders/${row.id}`}>
            Open order
          </Link>
        </span>
      ),
    },
  ]
  return <DataTable rows={orders} columns={columns} label={label} />
}
