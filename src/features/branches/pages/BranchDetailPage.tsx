import { BranchBookingSettings } from '@/features/admin/operations/ConfigurationPanels'
import { RecordActions } from '@/components/admin/RecordActions'
import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { BranchPaymentPolicyPanel } from '../components/BranchPaymentPolicyPanel'
import { netCollections } from '@/features/payments/utils/finance'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import {
  PageHeading,
  Panel,
  DetailList,
  StatusBadge,
  Badge,
  MetricCard,
  EmptyState,
} from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { BranchForm } from '../components/BranchForm'
import { displayDate, money } from '@/utils/date'
import type { AdminCustomer } from '@/types/admin'
export function BranchDetailPage() {
  const { id } = useParams<'id'>(),
    admin = useAdmin()
  const [editing, setEditing] = useState(false)
  const branch = admin.state.branches.find((row) => row.id === id)
  if (!branch)
    return (
      <EmptyState
        as="h1"
        title="This branch isn’t in the workspace."
        action={
          <AdminBackButton to="/branches">Back to branches</AdminBackButton>
        }
      />
    )
  const orders = admin.state.orders.filter(
    (row) => row.branchId === id && row.status !== 'Cancelled',
  )
  const customers = admin.state.customers.filter((row) => row.branchId === id)
  const columns: Column<AdminCustomer>[] = [
    {
      key: 'name',
      label: 'Customer',
      sortValue: (row) => row.name,
      render: (row) => (
        <Link className="admin-record-link" to={`/customers/${row.id}`}>
          <strong>{row.name}</strong>
          <small>{row.email}</small>
        </Link>
      ),
    },
    {
      key: 'segment',
      label: 'Segment',
      render: (row) => <StatusBadge status={row.segment} />,
    },
    { key: 'phone', label: 'Mobile', render: (row) => row.phone },
    {
      key: 'status',
      label: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
  ]
  return (
    <>
      <AdminBackButton to="/branches">Back to branches</AdminBackButton>
      <PageHeading
        eyebrow={`${branch.code} · ${branch.city}`}
        title={branch.name}
        description={branch.address}
        actions={
          <>
            <RecordActions kind="branch" id={branch.id} detail />
            <Button onClick={() => setEditing(true)}>
              <Icon name="edit" size={17} />
              Edit branch
            </Button>
          </>
        }
      />
      <div className="admin-metrics four-metrics">
        <MetricCard
          label="Recorded orders"
          value={orders.length}
          note="Excludes cancelled orders"
          icon="receipt"
        />
        <MetricCard
          label="Active orders"
          value={orders.filter((row) => row.status !== 'Delivered').length}
          note="Working queue for this branch"
          icon="clock"
          tone="pink"
        />
        <MetricCard
          label="Customers"
          value={customers.length}
          note="Assigned to this location"
          icon="users"
        />
        <MetricCard
          label="Collections"
          value={money(netCollections(admin.state, branch.id))}
          note="30-day history"
          icon="wallet"
          tone="green"
        />
      </div>
      <div className="admin-two-column">
        <Panel
          title="Branch essentials"
          action={<StatusBadge status={branch.status} />}
        >
          <DetailList
            items={[
              ['Manager', branch.manager],
              ['Mobile', branch.phone],
              ['Email', branch.email],
              ['City', branch.city],
              ['Opened', displayDate(branch.openedOn)],
              ['GSTIN', branch.gst || 'Not recorded'],
              ['Address', branch.address],
            ]}
          />
        </Panel>
        <Panel
          title="Ownership & franchise"
          action={
            <Badge tone={branch.ownership === 'Franchise' ? 'pink' : 'blue'}>
              {branch.ownership}
            </Badge>
          }
        >
          <DetailList
            items={
              branch.ownership === 'Franchise'
                ? [
                    ['Legal entity', branch.franchiseOwner],
                    ['Royalty', `${branch.royalty}%`],
                    ['Agreement start', displayDate(branch.openedOn)],
                    ['Billing scope', 'Branch-level reporting'],
                  ]
                : [
                    ['Ownership', 'Zippy company operated'],
                    ['Royalty', 'Not applicable'],
                    ['Operating lead', branch.manager],
                  ]
            }
          />
          <p className="admin-callout">
            Franchise details are sample administrative records. No agreement,
            royalty calculation or payout is executed.
          </p>
        </Panel>
      </div>
      <Panel
        title="Customers at this branch"
        description="Open a customer to review their contact and order history."
      >
        <DataTable
          rows={customers}
          columns={columns}
          label={`Customers at ${branch.name}`}
        />
      </Panel>
      <BranchBookingSettings key={branch.id} id={branch.id} />
      <BranchPaymentPolicyPanel
        key={`${branch.id}-${JSON.stringify(branch.paymentPolicy)}`}
        branch={branch}
      />
      {editing && (
        <BranchForm initial={branch} onClose={() => setEditing(false)} />
      )}
    </>
  )
}
