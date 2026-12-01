import { netCollections } from '@/features/payments/utils/finance'
import { orderQuantityLabel } from '@/features/orders/utils/orderPricing'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { AdminOrder } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import {
  PageHeading,
  Panel,
  MetricCard,
  SearchBox,
  StatusBadge,
  Avatar,
  Badge,
} from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { RevenueChart, ServiceMix } from '../components/OverviewCharts'
import { dayKey, displayDate, money, shiftDay } from '@/utils/date'
import { exportCsv } from '@/utils/exportCsv'
type Queue =
  | 'today'
  | 'pending'
  | 'progress'
  | 'due'
  | 'ready'
  | 'delivery'
  | 'bills'
  | 'collections'
export function DashboardPage() {
  const admin = useAdmin()
  const navigate = useNavigate()
  const [days, setDays] = useState(7),
    [queue, setQueue] = useState<Queue>('today'),
    [query, setQuery] = useState('')
  const [showAllTasks, setShowAllTasks] = useState(false)
  const today = dayKey()
  const orders = admin.state.orders.filter(
    (row) => admin.branchId === 'all' || row.branchId === admin.branchId,
  )
  const working = (row: AdminOrder) =>
    row.status !== 'Cancelled' && row.status !== 'Delivered'
  const filters: Record<Queue, (row: AdminOrder) => boolean> = {
    today: (row) => dayKey(new Date(row.createdAt)) === today,
    pending: (row) => row.status === 'Pending',
    progress: (row) => row.status === 'In progress',
    due: (row) => working(row) && row.dueDate === today,
    ready: (row) => row.status === 'Ready',
    delivery: (row) => row.status === 'Out for delivery',
    bills: (row) => row.status !== 'Cancelled' && row.total > row.paid,
    collections: (row) =>
      !!row.paidAt &&
      row.status !== 'Cancelled' &&
      dayKey(new Date(row.paidAt)) === today,
  }
  const labels: Record<Queue, string> = {
    today: 'Today’s orders',
    pending: 'Pending orders',
    progress: 'In-progress orders',
    due: 'Due today',
    ready: 'Ready orders',
    delivery: 'Deliveries in progress',
    bills: 'Pending bills',
    collections: 'Today’s collections',
  }
  const count = (key: Queue) => orders.filter(filters[key]).length
  const collected = netCollections(admin.state, admin.branchId, today)
  const billAmount = orders
    .filter(filters.bills)
    .reduce((sum, row) => sum + row.total - row.paid, 0)
  const rows = orders
    .filter(filters[queue])
    .filter((row) =>
      `${row.id} ${row.serviceName} ${admin.state.customers.find((customer) => customer.id === row.customerId)?.name ?? ''}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    )
  const overdue = orders.filter((row) => working(row) && row.dueDate < today)
  const tasks = admin.state.tasks.filter(
    (row) => admin.branchId === 'all' || row.branchId === admin.branchId,
  )
  const scope =
    admin.state.branches.find((branch) => branch.id === admin.branchId)?.name ??
    'all branches'
  const columns: Column<AdminOrder>[] = [
    {
      key: 'id',
      label: 'Order',
      sortValue: (row) => row.id,
      render: (row) => (
        <button
          type="button"
          className="admin-record-link"
          onClick={() => admin.openOrder(row.id)}
        >
          <strong>{row.id}</strong>
          <small>
            {
              admin.state.branches.find((branch) => branch.id === row.branchId)
                ?.name
            }
          </small>
        </button>
      ),
    },
    {
      key: 'customer',
      label: 'Customer',
      render: (row) => {
        const customer = admin.state.customers.find(
          (person) => person.id === row.customerId,
        )
        return (
          <Link
            to={`/customers/${row.customerId}`}
            className="admin-person-cell"
          >
            <Avatar name={customer?.name ?? 'Guest'} />
            <span>
              <strong>{customer?.name ?? 'Guest'}</strong>
              <small>{row.mode}</small>
            </span>
          </Link>
        )
      },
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
      key: 'status',
      label: 'Status',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'due',
      label: 'Due',
      sortValue: (row) => row.dueDate,
      render: (row) => (
        <span
          className={
            working(row) && row.dueDate < today ? 'admin-amount-due' : ''
          }
        >
          {displayDate(row.dueDate, true)}
        </span>
      ),
    },
    {
      key: 'total',
      label: 'Total',
      sortValue: (row) => row.total,
      render: (row) => money(row.total),
    },
    {
      key: 'action',
      label: 'Action',
      render: (row) => (
        <button
          type="button"
          className="admin-text-button"
          onClick={() => admin.openOrder(row.id)}
        >
          View details
        </button>
      ),
    },
  ]
  const metrics = [
    {
      key: 'today' as const,
      label: 'Today’s orders',
      value: count('today'),
      note: 'New orders received today',
      icon: 'receipt' as const,
      tone: 'blue' as const,
    },
    {
      key: 'pending' as const,
      label: 'Pending',
      value: count('pending'),
      note: 'Waiting for the first step',
      icon: 'clock' as const,
      tone: 'amber' as const,
    },
    {
      key: 'progress' as const,
      label: 'In progress',
      value: count('progress'),
      note: 'A little care in the making',
      icon: 'shirt' as const,
      tone: 'blue' as const,
    },
    {
      key: 'due' as const,
      label: 'Due today',
      value: count('due'),
      note: 'Keep these right on schedule',
      icon: 'calendar' as const,
      tone: 'pink' as const,
    },
    {
      key: 'ready' as const,
      label: 'Ready orders',
      value: count('ready'),
      note: 'Fresh, finished and ready',
      icon: 'checkCircle' as const,
      tone: 'green' as const,
    },
    {
      key: 'delivery' as const,
      label: 'Deliveries',
      value: count('delivery'),
      note: 'On their way to customers',
      icon: 'truck' as const,
      tone: 'blue' as const,
    },
    {
      key: 'bills' as const,
      label: 'Pending bills',
      value: count('bills'),
      note: `${money(billAmount)} outstanding`,
      icon: 'wallet' as const,
      tone: 'amber' as const,
    },
    {
      key: 'collections' as const,
      label: 'Today’s collections',
      value: money(collected),
      note: 'Net cash incl. top-ups, less refunds',
      icon: 'coins' as const,
      tone: 'pink' as const,
    },
  ]
  const periodStart = shiftDay(today, 1 - days)
  return (
    <>
      <PageHeading
        eyebrow="YOUR BUSINESS, BEAUTIFULLY IN VIEW"
        title={`A fresh start, ${admin.state.profileName.split(' ')[0] || 'team'}.`}
        description={`Here’s what’s happening across ${scope} today.`}
        actions={
          <>
            <span className="admin-date-chip">
              <Icon name="calendar" size={16} />
              {displayDate(today)}
            </span>
            <Button
              variant="secondary"
              onClick={() =>
                exportCsv(
                  'zippy-daily-overview.csv',
                  ['Metric', 'Value', 'Scope', 'Date IST'],
                  metrics.map((row) => [row.label, row.value, scope, today]),
                )
              }
            >
              <Icon name="download" size={17} />
              Export overview
            </Button>
          </>
        }
      />
      <div className="dashboard-welcome">
        <div>
          <span className="dashboard-welcome-label">
            <span />
            YOUR DAILY PULSE
          </span>
          <h2>A little clarity. A lot of possibility.</h2>
          <p>
            Every order, every branch, every customer — thoughtfully connected.
          </p>
        </div>
        <div className="dashboard-welcome-art" aria-hidden="true">
          <Icon name="shirt" size={72} />
          <span>
            <Icon name="sparkle" size={30} />
          </span>
        </div>
        <Link to="/branches" className="dashboard-welcome-link">
          Your branch network
          <Icon name="building" size={17} />
        </Link>
      </div>
      <div className="admin-metrics dashboard-metrics">
        {metrics.map((metric) => (
          <MetricCard
            key={metric.key}
            label={metric.label}
            value={metric.value}
            note={metric.note}
            icon={metric.icon}
            tone={metric.tone}
            active={queue === metric.key}
            onClick={() => {
              if (metric.key === 'collections') {
                navigate('/payments')
                return
              }
              setQueue(metric.key)
              setQuery('')
              requestAnimationFrame(() =>
                document.getElementById('dashboard-workbench')?.scrollIntoView({
                  behavior: window.matchMedia(
                    '(prefers-reduced-motion: reduce)',
                  ).matches
                    ? 'instant'
                    : 'smooth',
                  block: 'start',
                }),
              )
            }}
          />
        ))}
      </div>
      <div className="dashboard-analytics-heading">
        <div>
          <h2>Business at a glance</h2>
          <p>Real calculations from the current demo records.</p>
        </div>
        <div className="admin-segmented" aria-label="Chart period">
          {[7, 30].map((value) => (
            <button
              type="button"
              key={value}
              aria-pressed={days === value}
              onClick={() => setDays(value)}
            >
              Last {value} days
            </button>
          ))}
        </div>
      </div>
      <div className="dashboard-chart-grid">
        <RevenueChart
          orders={orders}
          days={days}
          payments={admin.state.payments.filter(
            (row) =>
              admin.branchId === 'all' || row.branchId === admin.branchId,
          )}
          refunds={admin.state.refunds.filter(
            (row) =>
              admin.branchId === 'all' || row.branchId === admin.branchId,
          )}
        />
        <ServiceMix
          orders={orders}
          catalogue={admin.state.catalogue}
          days={days}
        />
      </div>
      <div className="dashboard-bottom-grid">
        <Panel
          title="A little attention goes a long way"
          description="Your actionable to-do list for the day."
          action={
            <Badge tone={overdue.length ? 'amber' : 'green'}>
              {overdue.length} overdue
            </Badge>
          }
        >
          <div className="dashboard-tasks">
            {overdue.slice(0, showAllTasks ? 6 : 2).map((order) => (
              <div className="dashboard-order-task" key={order.id}>
                <span>
                  <Icon name="clock" size={18} />
                </span>
                <div>
                  <strong>Follow up on {order.id}</strong>
                  <small>
                    Due {displayDate(order.dueDate, true)} · {order.serviceName}
                  </small>
                </div>
                <button type="button" onClick={() => admin.openOrder(order.id)}>
                  Review
                </button>
              </div>
            ))}
            {orders
              .filter(filters.ready)
              .slice(0, showAllTasks ? 3 : 1)
              .map((order) => (
                <div className="dashboard-order-task ready-task" key={order.id}>
                  <span>
                    <Icon name="checkCircle" size={18} />
                  </span>
                  <div>
                    <strong>{order.id} is ready for its next step</strong>
                    <small>
                      {order.mode === 'Branch drop-off'
                        ? 'Confirm collection arrangements'
                        : 'Review dispatch arrangements'}
                    </small>
                  </div>
                  <button
                    type="button"
                    onClick={() => admin.openOrder(order.id)}
                  >
                    Open
                  </button>
                </div>
              ))}
            {tasks.map((task) => (
              <label
                className={`dashboard-check-task ${task.done ? 'is-done' : ''}`}
                key={task.id}
              >
                <input
                  type="checkbox"
                  checked={task.done}
                  onChange={() => admin.toggleTask(task.id)}
                />
                <span>
                  <strong>{task.title}</strong>
                  <small>{task.detail}</small>
                </span>
              </label>
            ))}
            {!overdue.length &&
              !tasks.length &&
              !orders.some(filters.ready) && (
                <p className="admin-menu-empty">
                  Nothing needs your attention in this branch right now.
                </p>
              )}
          </div>
          {(overdue.length > 2 || orders.filter(filters.ready).length > 1) && (
            <button
              type="button"
              className="dashboard-task-toggle"
              onClick={() => setShowAllTasks(!showAllTasks)}
            >
              {showAllTasks
                ? 'Show fewer order reminders'
                : 'Show more order reminders'}
            </button>
          )}
        </Panel>
        <Panel
          title="Branch performance"
          description={`Collections · last ${days} days`}
          action={
            <Link className="admin-text-button" to="/branches">
              View branches
            </Link>
          }
        >
          <div className="branch-performance">
            {admin.state.branches
              .filter(
                (branch) =>
                  admin.branchId === 'all' || branch.id === admin.branchId,
              )
              .map((branch) => {
                const local = orders.filter(
                  (order) =>
                    order.branchId === branch.id &&
                    order.status !== 'Cancelled' &&
                    dayKey(new Date(order.createdAt)) >= periodStart,
                )
                const amount = netCollections(
                  admin.state,
                  branch.id,
                  undefined,
                  periodStart,
                )
                const total = netCollections(
                  admin.state,
                  admin.branchId,
                  undefined,
                  periodStart,
                )
                return (
                  <button
                    type="button"
                    key={branch.id}
                    onClick={() => admin.setBranchId(branch.id)}
                  >
                    <span className="branch-performance-name">
                      <span>
                        <strong>{branch.name}</strong>
                        <small>
                          {branch.city} · {local.length} orders
                        </small>
                      </span>
                      <b>{money(amount)}</b>
                    </span>
                    <span className="branch-performance-track">
                      <span
                        style={{
                          width: `${total > 0 ? Math.max(0, Math.min(100, (amount / total) * 100)) : 0}%`,
                        }}
                      />
                    </span>
                  </button>
                )
              })}
          </div>
          <p className="admin-chart-note">
            Select a branch to focus the entire overview.
          </p>
        </Panel>
      </div>
      <section id="dashboard-workbench" className="dashboard-workbench">
        <Panel
          title="Your order workbench"
          description={`${labels[queue]} · ${rows.length} matching records`}
          action={<Badge>IST · Demo records</Badge>}
        >
          <div className="admin-toolbar dashboard-queue-toolbar">
            <div className="admin-queue-tabs" aria-label="Order queue">
              {(['today', 'due', 'ready', 'bills'] as const).map((value) => (
                <button
                  type="button"
                  key={value}
                  aria-pressed={queue === value}
                  onClick={() => {
                    setQueue(value)
                    setQuery('')
                  }}
                >
                  {labels[value]}
                  <span>{count(value)}</span>
                </button>
              ))}
            </div>
            <SearchBox
              value={query}
              onChange={setQuery}
              label="Search dashboard orders"
              placeholder="Search order or customer…"
            />
          </div>
          <DataTable rows={rows} columns={columns} label={labels[queue]} />
        </Panel>
      </section>
    </>
  )
}
