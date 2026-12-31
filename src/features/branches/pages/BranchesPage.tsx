import { AdminSkeleton } from '@/components/admin/Primitives'
import { RecordActions } from '@/components/admin/RecordActions'
import { useCrmFinance } from '@/features/crm/payments/data/useCrmFinance'
import { branchCollections } from '../data/branchCollections'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { AdminBranch } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useAdminAccess } from '@/features/auth/utils/AdminAccessContext'
import {
  PageHeading,
  Panel,
  MetricCard,
  SearchBox,
  StatusBadge,
  Badge,
  Avatar,
  IconButton,
  EmptyState,
} from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { BranchForm } from '../components/BranchForm'
import { BranchTimeSlotsDialog } from '../components/BranchTimeSlotsDialog'
import { money } from '@/utils/date'
import { exportCsv } from '@/utils/exportCsv'
import './branch-directory.css'
export function BranchesPage() {
  const admin = useAdmin()
  const access = useAdminAccess()
  const finance = useCrmFinance()
  const [query, setQuery] = useState(''),
    [status, setStatus] = useState('All'),
    [ownership, setOwnership] = useState('All')
  const [view, setView] = useState<'cards' | 'table'>('table')
  const [editing, setEditing] = useState<AdminBranch | null | undefined>(
    undefined,
  )
  const [slotsBranch, setSlotsBranch] = useState<AdminBranch | null>(null)
  const canManageSlots = (id: string) => access.superAdmin || access.grants.some(grant => grant.module === 'branches' && grant.action === 'manage' && (grant.branchId === null || grant.branchId === id))
  const scoped = admin.state.branches.filter(
    (branch) => admin.branchId === 'all' || branch.id === admin.branchId,
  )
  const rows = scoped.filter(
    (branch) =>
      `${branch.name} ${branch.code} ${branch.city} ${branch.manager} ${branch.franchiseOwner}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (status === 'All' || branch.status === status) &&
      (ownership === 'All' || branch.ownership === ownership),
  )
  const orders = (id: string) =>
    admin.state.orders.filter(
      (order) => order.branchId === id && order.status !== 'Cancelled',
    )
  const collections = (id: string) => branchCollections(finance.payments, finance.refunds, id)
  const columns: Column<AdminBranch>[] = [
    {
      key: 'name',
      label: 'Branch',
      sortValue: (row) => row.name,
      render: (row) => (
        <Link className="admin-record-link" to={`/branches/${row.id}`}>
          <strong>{row.name}</strong>
          <small>
            {row.code} · {row.city}
          </small>
        </Link>
      ),
    },
    {
      key: 'ownership',
      label: 'Ownership',
      render: (row) => (
        <Badge tone={row.ownership === 'Franchise' ? 'pink' : 'blue'}>
          {row.ownership}
        </Badge>
      ),
    },
    {
      key: 'manager',
      label: 'Manager',
      render: (row) => (
        <span className="admin-cell-stack">
          <strong>{row.manager}</strong>
          <small>{row.phone}</small>
        </span>
      ),
    },
    {
      key: 'orders',
      label: 'Orders',
      sortValue: (row) => orders(row.id).length,
      render: (row) => orders(row.id).length,
    },
    {
      key: 'collections',
      label: 'Collections',
      sortValue: (row) => collections(row.id),
      render: (row) => finance.loading ? <span className="admin-skeleton-bar" role="status" aria-label="Loading collections" /> : finance.error ? 'Unavailable' : money(collections(row.id)),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => <span className="branch-directory-status"><StatusBadge status={row.status} /></span>,
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (row) => (
        <div className="admin-row-actions">
          {canManageSlots(row.id) && <button type="button" className="admin-text-button" onClick={() => setSlotsBranch(row)}>Manage Time Slots</button>}
          {' '}
          <IconButton
            label={`Edit ${row.name}`}
            icon="edit"
            onClick={() => setEditing(row)}
          />
          <RecordActions kind="branch" id={row.id} />
        </div>
      ),
    },
  ]
  return (
    <>
      <PageHeading
        eyebrow="A CONNECTED BRANCH NETWORK"
        title="Branches"
        description="Bring your company-owned branches and franchise partners together."
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() =>
                exportCsv(
                  'zippy-branches.csv',
                  [
                    'Code',
                    'Branch',
                    'City',
                    'Ownership',
                    'Manager',
                    'Phone',
                    'Status',
                  ],
                  rows.map((row) => [
                    row.code,
                    row.name,
                    row.city,
                    row.ownership,
                    row.manager,
                    row.phone,
                    row.status,
                  ]),
                )
              }
            >
              <Icon name="download" size={17} />
              Export
            </Button>
            <Button onClick={() => setEditing(null)}>
              <Icon name="plus" size={18} />
              Add branch
            </Button>
          </>
        }
      />
      {admin.branchesLoading && <AdminSkeleton variant="table" />}
      {admin.branchesError && <p role="alert">{admin.branchesError} <button type="button" onClick={() => void admin.refreshBranches()}>Retry</button></p>}
      <div className="admin-metrics four-metrics">
        <MetricCard
          label="Branches in view"
          value={scoped.length}
          note="Your connected network"
          icon="building"
        />
        <MetricCard
          label="Active locations"
          value={scoped.filter((branch) => branch.status === 'Active').length}
          note="Open for daily operations"
          icon="checkCircle"
          tone="green"
        />
        <MetricCard
          label="Franchise partners"
          value={
            scoped.filter((branch) => branch.ownership === 'Franchise').length
          }
          note="Independent local ownership"
          icon="briefcase"
          tone="pink"
        />
        <MetricCard
          label="Cities covered"
          value={new Set(scoped.map((branch) => branch.city)).size}
          note="More neighbourhoods, more care"
          icon="pin"
        />
      </div>
      <Panel
        title="Your branch network"
        description={`${rows.length} matching locations · Collections reflect the past 30 days.`}
        action={
          <div className="admin-view-switch" aria-label="Branch view">
            <button
              type="button"
              aria-label="Card view"
              aria-pressed={view === 'cards'}
              onClick={() => setView('cards')}
            >
              <Icon name="grid" size={17} />
            </button>
            <button
              type="button"
              aria-label="Table view"
              aria-pressed={view === 'table'}
              onClick={() => setView('table')}
            >
              <Icon name="list" size={18} />
            </button>
          </div>
        }
      >
        <div className="admin-toolbar">
          <SearchBox
            value={query}
            onChange={setQuery}
            placeholder="Search branch, city or manager…"
            label="Search branches"
          />
          <select
            aria-label="Filter branch status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="All">All statuses</option>
            <option>Active</option>
            <option>Paused</option>
          </select>
          <select
            aria-label="Filter ownership"
            value={ownership}
            onChange={(event) => setOwnership(event.target.value)}
          >
            <option value="All">All ownership</option>
            <option>Company owned</option>
            <option>Franchise</option>
          </select>
          {(query || status !== 'All' || ownership !== 'All') && (
            <button
              type="button"
              className="admin-text-button"
              onClick={() => {
                setQuery('')
                setStatus('All')
                setOwnership('All')
              }}
            >
              Clear filters
            </button>
          )}
        </div>
        {finance.error && <p role="alert" className="admin-form-error">Collections unavailable: {finance.error}</p>}
        {view === 'table' ? (
          <DataTable key={`${admin.branchId}-${query}-${status}-${ownership}`} rows={rows} columns={columns} label="Branch network" />
        ) : rows.length ? (
          <div className="branch-card-grid">
            {rows.map((branch) => (
              <article className="branch-network-card" key={branch.id}>
                <div className="branch-card-top">
                  <span
                    className={`branch-building ${branch.ownership === 'Franchise' ? 'branch-building-pink' : ''}`}
                  >
                    <Icon name="building" size={25} />
                  </span>
                  <StatusBadge status={branch.status} />
                  <IconButton
                    label={`Edit ${branch.name}`}
                    icon="edit"
                    onClick={() => setEditing(branch)}
                  />
                </div>
                <Badge
                  tone={branch.ownership === 'Franchise' ? 'pink' : 'blue'}
                >
                  {branch.ownership}
                </Badge>
                <Link to={`/branches/${branch.id}`}>
                  <h3>{branch.name}</h3>
                </Link>
                <p className="branch-card-address">
                  <Icon name="pin" size={15} />
                  {branch.city} · {branch.code}
                </p>
                <div className="branch-card-manager">
                  <Avatar name={branch.manager} />
                  <span>
                    <strong>{branch.manager}</strong>
                    <small>Branch manager</small>
                  </span>
                </div>
                <div className="branch-card-stats">
                  <div>
                    <small>Orders</small>
                    <strong>{orders(branch.id).length}</strong>
                  </div>
                  <div>
                    <small>Collections</small>
                    <strong>{finance.loading ? <span className="admin-skeleton-bar value" role="status" aria-label="Loading collections" /> : finance.error ? 'Unavailable' : money(collections(branch.id))}</strong>
                  </div>
                </div>
                <RecordActions kind="branch" id={branch.id} />
                {canManageSlots(branch.id) && <button type="button" className="admin-text-button" onClick={() => setSlotsBranch(branch)}>Manage Time Slots</button>}
                <Link
                  to={`/branches/${branch.id}`}
                  className="branch-card-link"
                >
                  View branch details
                  <Icon name="chevron" size={16} />
                </Link>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState />
        )}
      </Panel>
      {editing !== undefined && (
        <BranchForm initial={editing} onClose={() => setEditing(undefined)} />
      )}
      {slotsBranch && <BranchTimeSlotsDialog branch={slotsBranch} onClose={() => setSlotsBranch(null)} />}
    </>
  )
}
