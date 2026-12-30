import { useState } from 'react'
import { AdminSkeleton, Badge, DetailList, Panel, StatusBadge } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/admin/AdminDialog'
import { Icon } from '@/components/ui/Icon'
import { money } from '@/utils/date'
import type { ActivityEntry } from '../data/recentActivity'

const timestamp = (value: string) => `${new Intl.DateTimeFormat('en-IN', {
  day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
  timeZone: 'Asia/Kolkata',
}).format(new Date(value))} IST`

export function RecentActivity({
  branchId,
  entries,
  loading = false,
}: {
  branchId: string
  entries: ActivityEntry[]
  loading?: boolean
}) {
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<ActivityEntry | null>(null)
  const scopedEntries = entries.filter((entry) => branchId === 'all' || entry.branchId === branchId)
  const pageSize = 4
  const pages = Math.max(1, Math.ceil(scopedEntries.length / pageSize))
  const current = Math.min(page, pages - 1)
  const start = current * pageSize

  return (
    <Panel
      title="Recent Activity"
      className="dashboard-activity"
      action={<Badge tone="neutral">Live activity</Badge>}
    >
      {scopedEntries.length ? (
        <>
          <ol className="dashboard-activity-list" aria-label="Recent activity">
            {scopedEntries.slice(start, start + pageSize).map((entry) => (
              <li key={entry.id}>
                <dl className="dashboard-activity-fields">
                  <div className="dashboard-activity-customer">
                    <dt className="sr-only">Customer and order</dt>
                    <dd>
                      <span className={`dashboard-activity-icon tone-${entry.tone}`} aria-hidden="true">
                        <Icon name={entry.icon} size={18} />
                      </span>
                      <span>
                        <strong>{entry.customer}</strong>
                        <small>{entry.orderId}</small>
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt className="sr-only">Service and price</dt>
                    <dd>
                      <strong>{entry.service}</strong>
                      <small>{entry.quantity} · <b>{money(entry.price)}</b></small>
                    </dd>
                  </div>
                  <div>
                    <dt className="sr-only">Branch and booking source</dt>
                    <dd>
                      <strong>{entry.branch}</strong>
                      <small>{entry.source}</small>
                    </dd>
                  </div>
                  <div>
                    <dt className="sr-only">Status and time</dt>
                    <dd>
                      <StatusBadge status={entry.status} />
                      <time dateTime={entry.at}>{timestamp(entry.at)}</time>
                    </dd>
                  </div>
                </dl>
                <button
                  type="button"
                  className="admin-text-button"
                  aria-haspopup="dialog"
                  aria-label={`View ${entry.orderId} details for ${entry.customer}`}
                  onClick={() => setSelected(entry)}
                >
                  View
                </button>
              </li>
            ))}
          </ol>
          <footer className="dashboard-activity-footer">
            <span role="status" aria-live="polite">
              {start + 1}–{Math.min(start + pageSize, scopedEntries.length)} of {scopedEntries.length}
            </span>
            <nav aria-label="Activity pages">
              <button type="button" aria-label="Previous activity page" disabled={current === 0} onClick={() => setPage(current - 1)}>
                <Icon name="chevron" size={16} className="activity-previous" />
              </button>
              <button type="button" aria-label="Next activity page" disabled={current === pages - 1} onClick={() => setPage(current + 1)}>
                <Icon name="chevron" size={16} />
              </button>
            </nav>
          </footer>
        </>
      ) : loading ? <AdminSkeleton variant="list" rows={2} /> : <p className="dashboard-activity-empty">No recent activity for this branch.</p>}
      {selected && (
        <Dialog title={`Order ${selected.orderId}`} onClose={() => setSelected(null)} className="admin-dialog dashboard-order-dialog dashboard-activity-dialog">
          <div className="dashboard-order-content">
            <Badge tone={selected.tone}>Live activity</Badge>
            <DetailList items={[
              ['Customer', selected.customer],
              ['Order ID', selected.orderId],
              ['Status', <StatusBadge key="status" status={selected.status} />],
              ['Service', selected.service],
              ['Quantity', selected.quantity],
              ['Price', money(selected.price)],
              ['Branch', selected.branch],
              ['Booking source', selected.source],
              ['Timestamp', timestamp(selected.at)],
              ['Activity', selected.title],
              ['Activity ID', selected.id],
            ]} />
            <p className="dashboard-activity-description">{selected.detail}</p>
          </div>
          <div className="admin-form-actions">
            <Button variant="secondary" onClick={() => setSelected(null)}>Close</Button>
          </div>
        </Dialog>
      )}
    </Panel>
  )
}
