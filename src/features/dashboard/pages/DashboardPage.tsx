import { netCollections } from '@/features/payments/utils/finance'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { AdminOrder } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import {
  Panel,
  StatusBadge,
  DetailList,
} from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { Dialog } from '@/components/admin/AdminDialog'
import { RevenueChart, ServiceMix } from '../components/OverviewCharts'
import { RecentActivity } from '../components/RecentActivity'
import { dayKey, displayDate, money, shiftDay } from '@/utils/date'
import { exportCsv } from '@/utils/exportCsv'
import './dashboard.css'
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
  const [days, setDays] = useState(7)
  const [previewBranchId, setPreviewBranchId] = useState<string | null>(null)
  const previewBranch = admin.state.branches.find(
    (branch) => branch.id === previewBranchId,
  )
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
  const count = (key: Queue) => orders.filter(filters[key]).length
  const collected = netCollections(admin.state, admin.branchId, today)
  const billAmount = orders
    .filter(filters.bills)
    .reduce((sum, row) => sum + row.total - row.paid, 0)
  const scope =
    admin.state.branches.find((branch) => branch.id === admin.branchId)?.name ??
    'all branches'
  const metrics = [
    {
      key: 'today' as const,
      label: 'Today’s orders',
      value: count('today'),
      icon: 'receipt' as const,
      tone: 'blue' as const,
    },
    {
      key: 'pending' as const,
      label: 'Pending',
      value: count('pending'),
      icon: 'clock' as const,
      tone: 'amber' as const,
    },
    {
      key: 'progress' as const,
      label: 'In progress',
      value: count('progress'),
      icon: 'shirt' as const,
      tone: 'blue' as const,
    },
    {
      key: 'due' as const,
      label: 'Due today',
      value: count('due'),
      icon: 'calendar' as const,
      tone: 'pink' as const,
    },
    {
      key: 'ready' as const,
      label: 'Ready orders',
      value: count('ready'),
      icon: 'checkCircle' as const,
      tone: 'green' as const,
    },
    {
      key: 'delivery' as const,
      label: 'Deliveries',
      value: count('delivery'),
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
      note: 'Net cash · incl. top-ups, less refunds',
      icon: 'coins' as const,
      tone: 'pink' as const,
    },
  ]
  const periodStart = shiftDay(today, 1 - days)
  return (
    <div className="admin-dashboard">
      <header className="dashboard-heading">
        <div>
          <h1>Dashboard</h1>
          <p>{scope} · {displayDate(today)} · IST</p>
        </div>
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
          Export
        </Button>
      </header>
      <div className="admin-metrics dashboard-metrics">
        {metrics.map((metric) => (
          <button
            type="button"
            key={metric.key}
            className="dashboard-metric"
            onClick={() => {
              if (metric.key === 'collections') {
                navigate('/payments')
                return
              }
              const statusByMetric = {
                pending: 'Pending',
                progress: 'In progress',
                ready: 'Ready',
                delivery: 'Out for delivery',
              }
              const params = new URLSearchParams(
                metric.key in statusByMetric
                  ? { status: statusByMetric[metric.key as keyof typeof statusByMetric] }
                  : { queue: metric.key },
              )
              navigate(`/orders?${params}`)
            }}
          >
            <span className="dashboard-metric-label">
              <Icon
                name={metric.icon}
                size={16}
                className={`dashboard-metric-icon tone-${metric.tone}`}
              />
              {metric.label}
            </span>
            <strong>{metric.value}</strong>
            {'note' in metric && <small>{metric.note}</small>}
          </button>
        ))}
      </div>
      <RecentActivity key={admin.branchId} branchId={admin.branchId} />
      <div className="dashboard-analytics-heading">
        <div>
          <h2>Overview</h2>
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
                    aria-haspopup="dialog"
                    aria-label={`View ${branch.name} performance`}
                    onClick={() => setPreviewBranchId(branch.id)}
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
        </Panel>
      </div>
      {previewBranch && (
        <Dialog
          title={previewBranch.name}
          onClose={() => setPreviewBranchId(null)}
          className="admin-dialog dashboard-order-dialog dashboard-branch-dialog"
        >
          <div className="dashboard-order-content">
            <div className="dashboard-branch-summary">
              <StatusBadge status={previewBranch.status} />
              <span>Last {days} days</span>
            </div>
            <DetailList
              items={[
                ['Branch code', previewBranch.code],
                ['City', previewBranch.city],
                ['Manager', previewBranch.manager],
                ['Phone', previewBranch.phone],
                ['Email', previewBranch.email],
                ['Ownership', previewBranch.ownership],
                ['Address', previewBranch.address],
                [
                  'Orders',
                  String(
                    admin.state.orders.filter(
                      (order) =>
                        order.branchId === previewBranch.id &&
                        order.status !== 'Cancelled' &&
                        dayKey(new Date(order.createdAt)) >= periodStart,
                    ).length,
                  ),
                ],
                [
                  'Net collections',
                  money(
                    netCollections(
                      admin.state,
                      previewBranch.id,
                      undefined,
                      periodStart,
                    ),
                  ),
                ],
              ]}
            />
          </div>
          <div className="admin-form-actions">
            <Button variant="secondary" onClick={() => setPreviewBranchId(null)}>
              Close
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  )
}
