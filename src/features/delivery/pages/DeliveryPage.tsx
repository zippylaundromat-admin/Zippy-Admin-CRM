import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import type { DeliveryTask } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import {
  PageHeading,
  Panel,
  MetricCard,
  SearchBox,
  StatusBadge,
  Avatar,
} from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { Button } from '@/components/ui/Button'
import { AssignmentDialog } from '../components/AssignmentDialog'
import { dayKey, displayDate } from '@/utils/date'
export function DeliveryPage() {
  const admin = useAdmin(),
    [params] = useSearchParams(),
    [query, setQuery] = useState(params.get('order') ?? ''),
    [status, setStatus] = useState('All'),
    [kind, setKind] = useState('All'),
    [assign, setAssign] = useState(false)
  const scoped = admin.state.deliveries.filter(
    (row) => admin.branchId === 'all' || row.branchId === admin.branchId,
  )
  const rows = scoped.filter(
    (row) =>
      `${row.id} ${row.orderId} ${admin.state.agents.find((agent) => agent.id === row.agentId)?.name ?? ''}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (status === 'All' || row.status === status) &&
      (kind === 'All' || row.kind === kind),
  )
  const columns: Column<DeliveryTask>[] = [
    {
      key: 'id',
      label: 'Assignment',
      render: (row) => (
        <Link className="admin-record-link" to={`/delivery/${row.id}`}>
          <strong>
            {row.id} · {row.kind}
          </strong>
          <small>{row.orderId}</small>
        </Link>
      ),
    },
    {
      key: 'rider',
      label: 'Rider / branch',
      render: (row) => (
        <span className="admin-cell-stack">
          <strong>
            {admin.state.agents.find((agent) => agent.id === row.agentId)?.name}
          </strong>
          <small>
            {
              admin.state.branches.find((branch) => branch.id === row.branchId)
                ?.name
            }
          </small>
        </span>
      ),
    },
    {
      key: 'date',
      label: 'Schedule',
      sortValue: (row) => row.date,
      render: (row) => (
        <span className="admin-cell-stack">
          <strong>{displayDate(row.date)}</strong>
          <small>{row.window}</small>
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'action',
      label: 'Action',
      render: (row) => (
        <Link className="admin-text-button" to={`/delivery/${row.id}`}>
          Manage task
        </Link>
      ),
    },
  ]
  return (
    <>
      <PageHeading
        eyebrow="THOUGHTFUL CARE, RIGHT TO THE DOOR"
        title="Delivery operations."
        description="Coordinate pickups, rider workloads and the last mile of every fresh start."
        actions={
          <Button onClick={() => setAssign(true)}>
            Assign pickup / delivery
          </Button>
        }
      />
      <div className="admin-metrics four-metrics">
        <MetricCard
          label="Tasks today"
          value={scoped.filter((row) => row.date === dayKey()).length}
          note="Across the selected branch scope"
          icon="calendar"
        />
        <MetricCard
          label="On route"
          value={scoped.filter((row) => row.status === 'On route').length}
          note="Pickups and deliveries in motion"
          icon="truck"
          tone="pink"
        />
        <MetricCard
          label="Scheduled"
          value={scoped.filter((row) => row.status === 'Scheduled').length}
          note="Waiting for route start"
          icon="clock"
        />
        <MetricCard
          label="Completed tasks"
          value={scoped.filter((row) => row.status === 'Completed').length}
          note="Recorded demo handovers"
          icon="checkCircle"
          tone="green"
        />
      </div>
      <Panel
        title="Rider availability"
        description="Sample riders only. Active workload includes scheduled and on-route tasks."
      >
        <div className="ops-rider-grid">
          {admin.state.agents
            .filter(
              (agent) =>
                admin.branchId === 'all' || agent.branchId === admin.branchId,
            )
            .map((agent) => {
              const load = admin.state.deliveries.filter(
                (task) =>
                  task.agentId === agent.id &&
                  ['Scheduled', 'On route'].includes(task.status),
              ).length
              return (
                <article className="ops-rider-card" key={agent.id}>
                  <Avatar name={agent.name} />
                  <div>
                    <strong>{agent.name}</strong>
                    <small>
                      {
                        admin.state.branches.find(
                          (branch) => branch.id === agent.branchId,
                        )?.name
                      }
                    </small>
                    <span>
                      {load}/{agent.capacity} active tasks
                    </span>
                  </div>
                  <StatusBadge status={agent.status} />
                </article>
              )
            })}
        </div>
      </Panel>
      <Panel
        title="Pickup & delivery board"
        description={`${rows.length} matching tasks`}
      >
        <div className="admin-toolbar">
          <SearchBox
            value={query}
            onChange={setQuery}
            label="Search delivery tasks"
            placeholder="Task, order or rider…"
          />
          <select
            aria-label="Filter task kind"
            value={kind}
            onChange={(event) => setKind(event.target.value)}
          >
            <option>All</option>
            <option>Pickup</option>
            <option>Delivery</option>
          </select>
          <select
            aria-label="Filter delivery status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            {[
              'All',
              'Scheduled',
              'On route',
              'Completed',
              'Failed',
              'Cancelled',
            ].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
          <button
            type="button"
            className="admin-text-button"
            onClick={() => {
              setQuery('')
              setStatus('All')
              setKind('All')
            }}
          >
            Clear filters
          </button>
        </div>
        <DataTable
          rows={rows}
          columns={columns}
          label="Delivery operations board"
        />
      </Panel>
      {assign && (
        <AssignmentDialog
          initial={null}
          orderId={params.get('order') ?? ''}
          onClose={() => setAssign(false)}
        />
      )}
    </>
  )
}
