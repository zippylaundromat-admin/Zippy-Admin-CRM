import { isValidElement, useId, useState, type ReactNode } from 'react'
import { Dialog } from '@/features/crm/components/CrmDialog'
import { Icon, type IconName } from '@/components/ui/Icon'
import '../styles/crm-records.css'
import '../styles/crm-skeleton.css'

export function CrmSkeleton({ variant = 'rows', rows = 4 }: { variant?: 'rows' | 'cards' | 'detail' | 'list'; rows?: number }) {
  return <div className={`crm-skeleton crm-skeleton-${variant}`} role="status" aria-label="Loading content">
    <span className="sr-only">Loading content</span>
    {Array.from({ length: rows }, (_, index) => <div className="crm-skeleton-item" key={index} aria-hidden="true">
      <span className="crm-skeleton-bar crm-skeleton-lead" />
      <span className="crm-skeleton-bar crm-skeleton-middle" />
      <span className="crm-skeleton-bar crm-skeleton-end" />
      {variant === 'rows' && <><span className="crm-skeleton-bar crm-skeleton-state" /><span className="crm-skeleton-bar crm-skeleton-action" /></>}
    </div>)}
  </div>
}
export function CrmSkeletonBar({ label = 'Loading value' }: { label?: string }) {
  return <span className="crm-skeleton-bar crm-skeleton-value" role="status" aria-label={label} />
}

type Tone = 'green' | 'blue' | 'amber' | 'orange' | 'red' | 'purple' | 'neutral'
function statusTone(status: string): Tone {
  if (['Paid', 'Delivered', 'Completed', 'Succeeded', 'Active', 'Approved', 'Available', 'Present', 'Reconciled', 'Resolved'].includes(status)) return 'green'
  if (['Failed', 'Rejected', 'Cancelled', 'Overdue', 'Expired', 'Exhausted', 'Low stock', 'Absent'].includes(status)) return 'red'
  if (['In progress', 'In Progress', 'On route', 'Customer handover', 'High', 'Half day'].includes(status)) return 'orange'
  if (['Pending', 'Awaiting Ready', 'Awaiting branch receipt', 'Unpaid', 'Partially paid', 'Rescheduled', 'Draft', 'To do', 'To reconcile', 'Open', 'Escalated'].includes(status)) return 'amber'
  if (['Ready', 'Arrived', 'VIP'].includes(status)) return 'purple'
  if (['Accepted', 'Scheduled', 'Corporate', 'Submitted', 'Refunded', 'Partially refunded'].includes(status)) return 'blue'
  return 'neutral'
}
export function CrmBadge({ status }: { status: string }) {
  const tone = statusTone(status), icon: IconName = tone === 'green' ? 'checkCircle' : tone === 'red' ? 'info' : tone === 'amber' ? 'clock' : tone === 'orange' ? 'truck' : tone === 'purple' ? 'sparkle' : 'shield'
  return <span className={`crm-badge crm-status-${tone}`}><Icon name={icon} size={13} /><span>{status}</span></span>
}
function fieldIcon(value: string): { icon: IconName; tone: Tone } {
  if (/task|follow-up/i.test(value)) return { icon: 'checkCircle', tone: 'orange' }
  if (/order|invoice/i.test(value)) return { icon: 'receipt', tone: 'blue' }
  if (/customer|person|staff|rider|team|connection|people/i.test(value)) return { icon: 'users', tone: 'blue' }
  if (/wallet|balance|amount|payment|collection|receipt|subtotal|discount|refund|total|value|base/i.test(value)) return { icon: 'coins', tone: 'green' }
  if (/date|due|time|schedule|attendance|leave/i.test(value)) return { icon: 'calendar', tone: 'amber' }
  if (/inventory|stock|item|care|service|unit/i.test(value)) return { icon: 'layers', tone: 'purple' }
  if (/branch|address|location/i.test(value)) return { icon: 'building', tone: 'blue' }
  if (/offer|coupon|benefit/i.test(value)) return { icon: 'sparkle', tone: 'purple' }
  if (/status|progress|level|kind|movement/i.test(value)) return { icon: 'checkCircle', tone: 'orange' }
  if (/report|comparison/i.test(value)) return { icon: 'chart', tone: 'blue' }
  if (/phone|mobile/i.test(value)) return { icon: 'phone', tone: 'blue' }
  if (/name/i.test(value)) return { icon: 'users', tone: 'blue' }
  return { icon: 'receipt', tone: 'blue' }
}
export function CrmPanel({ title, subtitle, action, children, className = '' }: { title: string; subtitle?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  const decoration = fieldIcon(title)
  return <section className={`crm-panel ${className}`}><header><div className="crm-panel-heading"><span className={`crm-field-icon is-${decoration.tone}`}><Icon name={decoration.icon} size={19} /></span><div><h2>{title}</h2>{subtitle && <p>{subtitle}</p>}</div></div>{action}</header>{children}</section>
}
export function CrmEmpty({ children }: { children: ReactNode }) { return <div className="crm-empty"><Icon name="search" size={26} /><h3>No matching records</h3><p>{children}</p></div> }
function previewText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(previewText).filter(Boolean).join(' · ')
  if (isValidElement<Record<string, unknown>>(node)) {
    if (typeof node.props['status'] === 'string') return node.props['status']
    return previewText(node.props['children'] as ReactNode)
  }
  return ''
}
type Column<T> = { key: string; label: string; render: (row: T) => ReactNode }
export function CrmTable<T extends { id: string }>({ rows, columns, label, pageSize = 5, onView, loading = false }: { rows: T[]; columns: Column<T>[]; label: string; pageSize?: number; onView?: (row: T) => void; loading?: boolean }) {
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = rows.find(row => row.id === selectedId)
  const listId = useId(), [size, setSize] = useState(pageSize), [position, setPosition] = useState({ key: '', page: 1 })
  const rowKey = rows.map(row => row.id).join('|'), key = `${rowKey}:${size}`, count = Math.max(1, Math.ceil(rows.length / size)), current = Math.min(position.key === key ? position.page : 1, count)
  const statusColumn = columns.find(column => ['status', 'level'].includes(column.key))
  const fields = columns.filter(column => !['status', 'level', 'action', 'actions', 'assign', 'refund', 'next'].includes(column.key))
  const first = fields[0], second = fields[1], third = fields.slice(2).find(column => /date|due|amount|balance|stock|total|value|discount/.test(column.key)) ?? fields[2]
  function preview(row: T, column: Column<T> | undefined, primary = false) {
    if (!column) return <span className="crm-record-preview is-empty" aria-hidden="true" />
    const decoration = fieldIcon(`${column.key} ${column.label}`), text = previewText(column.render(row)) || row.id
    return <span className={`crm-record-preview ${primary ? 'is-primary' : ''}`}><span className={`crm-field-icon is-${decoration.tone}`}><Icon name={decoration.icon} size={primary ? 19 : 16} /></span><span><small>{column.label}</small><strong title={text}>{text}</strong></span></span>
  }
  if (loading) return <CrmSkeleton variant="rows" rows={Math.min(pageSize, 5)} />
  if (!rows.length) return <CrmEmpty>Try another branch, date range, search or status.</CrmEmpty>
  return <><div className="crm-record-list" role="region" aria-label={label}>
    <div className="crm-record-rows" key={`${listId}-${key}-${current}`}>
      {rows.slice((current - 1) * size, current * size).map(row => {
        const record = row as T & { status?: unknown; done?: unknown }
        const status = statusColumn ? previewText(statusColumn.render(row)) : typeof record.status === 'string' ? record.status : typeof record.done === 'boolean' ? record.done ? 'Completed' : 'To do' : ''
        return <article className="crm-record-row" key={row.id}>
          <button type="button" className="crm-record-summary" aria-label={`View ${row.id}`} onClick={() => onView ? onView(row) : setSelectedId(row.id)}>
            {preview(row, first, true)}{preview(row, second)}{preview(row, third)}
            <span className="crm-record-state">{status && <CrmBadge status={status} />}</span><span className="crm-record-expand">View<Icon name="eye" size={16} /></span>
          </button>
        </article>
      })}
    </div>
    <footer className="crm-record-pagination"><span aria-live="polite">{(current - 1) * size + 1}–{Math.min(current * size, rows.length)} of {rows.length}</span><label>Per page<select aria-label={`Rows per page for ${label}`} value={size} onChange={event => setSize(Number(event.target.value))}>{[...new Set([pageSize, 5, 10, 20])].sort((a, b) => a - b).map(value => <option key={value}>{value}</option>)}</select></label><div><button type="button" disabled={current === 1} aria-label={`Previous page of ${label}`} onClick={() => setPosition({ key, page: current - 1 })}><Icon name="chevron" className="crm-flip" size={16} /></button><span>Page {current} of {count}</span><button type="button" disabled={current === count} aria-label={`Next page of ${label}`} onClick={() => setPosition({ key, page: current + 1 })}><Icon name="chevron" size={16} /></button></div></footer>
  </div>{selected && <Dialog title={`${selected.id} · Details`} className="crm-dialog crm-record-popup" onClose={() => setSelectedId(null)}><div className="crm-record-detail"><dl>{columns.map(column => <div key={column.key} className={['action', 'actions', 'assign', 'refund'].includes(column.key) ? 'is-actions' : ''}><dt>{column.label}</dt><dd>{column.render(selected)}</dd></div>)}</dl></div></Dialog>}</>
}
