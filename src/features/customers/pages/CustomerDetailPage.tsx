import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { orderQuantityLabel } from '@/features/orders/utils/orderPricing'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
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
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { CustomerForm } from '../components/CustomerForm'
import { displayDate, money } from '@/utils/date'
export function CustomerDetailPage() {
  const { id } = useParams<'id'>(),
    admin = useAdmin()
  const [editing, setEditing] = useState(false)
  const customer = admin.state.customers.find((row) => row.id === id)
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
  const orders = admin.state.orders.filter((row) => row.customerId === id)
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
          row.status === 'Cancelled' ? 0 : Math.max(0, row.total - row.paid),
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
        actions={
          <Button onClick={() => setEditing(true)}>
            <Icon name="edit" size={17} />
            Edit customer
          </Button>
        }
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
            valid.reduce(
              (sum, row) => sum + Math.max(0, row.total - row.paid),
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
          note="Live local balance"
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
              ['Mobile', `+91 ${customer.phone}`],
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
          action={
            <button
              type="button"
              className="admin-text-button"
              onClick={() => setEditing(true)}
            >
              Edit notes
            </button>
          }
        >
          <div className="customer-care-note">
            <Icon name="sparkle" size={24} />
            <p>
              {customer.notes ||
                'No care preferences recorded yet. Add a note to make their next visit more personal.'}
            </p>
          </div>
          <p className="admin-callout">
            Internal notes are visible only in this workspace. No customer
            message is sent.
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
      {editing && (
        <CustomerForm initial={customer} onClose={() => setEditing(false)} />
      )}
    </>
  )
}
