import { AdminSkeleton } from '@/components/admin/Primitives'
import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { orderDue, orderQuantityLabel } from '@/features/orders/utils/orderPricing'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useState } from 'react'
import type { AdminOrder } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import {
  PageHeading,
  Panel,
  DetailList,
  Avatar,
  Badge,
  StatusBadge,
  MetricCard,
  EmptyState,
} from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { Icon } from '@/components/ui/Icon'
import { Button } from '@/components/ui/Button'
import { CustomerForm } from '../components/CustomerForm'
import { CustomerDeleteDialog } from '../components/CustomerDeleteDialog'
import { displayDate, money } from '@/utils/date'
export function CustomerDetailPage() {
  const { id } = useParams<'id'>(),
    admin = useAdmin()
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const customer = admin.state.customers.find((row) => row.id === id)
  if (admin.ordersLoading) return <AdminSkeleton variant="detail" />
  if (admin.customersError) return <p role="alert">{admin.customersError}</p>
  if (!customer)
    return (
      <EmptyState
        as="h1"
        title="This customer isn’t in the workspace."
        action={
          <AdminBackButton to="/customers">
            Back to customers
          </AdminBackButton>
        }
      />
    )
  const branch = admin.state.branches.find(
    (row) => row.id === customer.branchId,
  )
  const orders = admin.state.orders.filter((row) => row.customerId === id && (admin.branchId === 'all' || row.branchId === admin.branchId))
  const valid = orders.filter((row) => row.status !== 'Cancelled')
  const columns: Column<AdminOrder>[] = [
    {
      key: 'id',
      label: 'Order',
      sortValue: (row) => row.id,
      render: (row) => (
        <button
          type="button"
          className="admin-text-button"
          onClick={() => admin.openOrder(row.id)}
        >
          {row.id}
        </button>
      ),
    },
    {
      key: 'service',
      label: 'Service',
      render: (row) => (
        <span className="admin-cell-stack">
          <strong>{row.serviceName}</strong>
          <small>{orderQuantityLabel(row)}</small>
        </span>
      ),
    },
    {
      key: 'date',
      label: 'Created',
      sortValue: (row) => row.createdAt,
      render: (row) => displayDate(row.createdAt, true),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'amount',
      label: 'Total',
      sortValue: (row) => row.total,
      render: (row) => money(row.total),
    },
    {
      key: 'balance',
      label: 'Balance due',
      render: (row) =>
        money(
          orderDue(row),
        ),
    },
  ]
  return (
    <>
      <AdminBackButton to="/customers">
        Back to customers
      </AdminBackButton>
      <PageHeading
        eyebrow={`CUSTOMER PROFILE · ${customer.id}`}
        title={customer.name}
        description={`A Zippy customer since ${displayDate(customer.joinedOn)}.`}
        actions={<><Button variant="secondary" onClick={() => setDeleting(true)}>Delete</Button><Button onClick={() => setEditing(true)}><Icon name="edit" size={17} />Edit customer</Button></>}
      />
      <div className="admin-metrics four-metrics">
        <MetricCard
          label="Orders placed"
          value={orders.length}
          note="Includes any cancelled orders"
          icon="receipt"
        />
        <MetricCard
          label="Order value"
          value={money(valid.reduce((sum, row) => sum + row.total, 0))}
          note="Non-cancelled orders, including drafts"
          icon="coins"
          tone="green"
        />
        <MetricCard
          label="Outstanding"
          value={money(
            customer.outstanding ?? valid.reduce(
              (sum, row) => sum + orderDue(row),
              0,
            ),
          )}
          note="Open invoice balances"
          icon="wallet"
          tone="amber"
        />
        <MetricCard
          label="Wallet preview"
          value={
            <Link to={`/wallet/${customer.id}`}>{money(customer.wallet)}</Link>
          }
          note="Current branch scope"
          icon="wallet"
          tone="pink"
        />
      </div>
      <div className="admin-two-column">
        <Panel
          title="A closer connection"
          action={<StatusBadge status={customer.status} />}
        >
          <div className="admin-profile-summary">
            <Avatar name={customer.name} size="large" />
            <div>
              <h3>{customer.name}</h3>
              <Badge tone={customer.segment === 'VIP' ? 'pink' : 'blue'}>
                {customer.segment}
              </Badge>
            </div>
          </div>
          <DetailList
            items={[
              ['Email', customer.email],
              ['Mobile', customer.phoneE164 ?? `+91 ${customer.phone}`],
              [
                'Home branch',
                branch ? (
                  <Link to={`/branches/${branch.id}`}>{branch.name}</Link>
                ) : (
                  'Not assigned'
                ),
              ],
              ['Address', customer.address],
              ['Joined', displayDate(customer.joinedOn)],
            ]}
          />
        </Panel>
        <Panel
          title="Care preferences & notes"
        >
          <div className="customer-care-note">
            <Icon name="sparkle" size={24} />
            <p>
              {customer.notes || 'No care preferences recorded.'}
            </p>
          </div>
          <p className="admin-callout">
            These internal notes do not send a customer message.
          </p>
        </Panel>
      </div>
      <Panel
        title="Order history"
        description="Open an order to review progress or record a collection."
      >
        <DataTable
          rows={orders}
          columns={columns}
          label={`Orders for ${customer.name}`}
        />
      </Panel>
      {editing && <CustomerForm initial={customer} onClose={() => setEditing(false)} />}
      {deleting && <CustomerDeleteDialog customer={customer} onClose={() => setDeleting(false)} onDeleted={() => navigate('/customers', { replace: true })} />}
    </>
  )
}
