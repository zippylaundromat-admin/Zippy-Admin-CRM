import { adminDescription, adminEyebrow, adminHeading } from './adminCopy'
import { adminContent, adminText } from './adminText'
import type { ReactNode, ComponentPropsWithoutRef } from 'react'
import { Icon, type IconName } from '@/components/ui/Icon'
import { classNames } from '@/utils/classNames'
import './admin-skeleton.css'
export function AdminSkeleton({ variant = 'table', rows = 4 }: { variant?: 'table' | 'cards' | 'list' | 'detail'; rows?: number }) {
  return <div className={`admin-skeleton admin-skeleton-${variant}`} role="status" aria-label="Loading content">
    <span className="sr-only">Loading content</span>
    {variant === 'cards' ? Array.from({ length: rows }, (_, index) => <div className="admin-skeleton-card" key={index}><span className="admin-skeleton-bar short" /><span className="admin-skeleton-bar value" /><span className="admin-skeleton-bar medium" /></div>)
      : Array.from({ length: rows }, (_, index) => <div className="admin-skeleton-row" key={index}><span className="admin-skeleton-bar medium" /><span className="admin-skeleton-bar" /><span className="admin-skeleton-bar short" /></div>)}
  </div>
}
export function PageHeading({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string
  title: string
  description: string
  actions?: ReactNode
}) {
  return (
    <header className="admin-page-heading">
      <div>
        <p className="admin-eyebrow">{adminText(adminEyebrow(eyebrow))}</p>
        <h1>{adminText(adminHeading(title))}</h1>
        {adminDescription(description) && <p>{adminText(adminDescription(description))}</p>}
      </div>
      {actions && <div className="admin-heading-actions">{actions}</div>}
    </header>
  )
}
export function Panel({
  title,
  description,
  action,
  children,
  className,
}: {
  title: string
  description?: string
  action?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={classNames('admin-panel', className)}>
      <header className="admin-panel-heading">
        <div>
          <h2>{adminText(adminHeading(title))}</h2>
          {description && adminDescription(description) && <p>{adminText(adminDescription(description))}</p>}
        </div>
        {action}
      </header>
      {adminContent(children)}
    </section>
  )
}
export function Badge({
  children,
  tone = 'blue',
}: {
  children: ReactNode
  tone?: 'blue' | 'pink' | 'green' | 'amber' | 'red' | 'neutral'
}) {
  return <span className={`admin-badge tone-${tone}`}>{adminContent(children)}</span>
}
export function StatusBadge({ status }: { status: string }) {
  const tone = [
    'Active',
    'Delivered',
    'Paid',
    'Succeeded',
    'Completed',
    'Available', 'Approved', 'Present', 'Resolved', 'Responded', 'Earned', 'Acknowledged',
  ].includes(status)
    ? 'green'
    : ['Paused', 'Inactive', 'Draft', 'Off duty', 'Expired', 'Exhausted'].includes(
          status,
        )
      ? 'neutral'
      : ['Failed', 'Rejected', 'Absent', 'Declined', 'Cancelled', 'Void', 'Overdue'].includes(status)
        ? 'red'
        : ['Pending', 'Unpaid', 'Partially paid', 'Open', 'Unread', 'Requested', 'Submitted', 'Rescheduled', 'Low stock', 'Half day', 'To reconcile'].includes(status)
          ? 'amber'
          : status === 'Ready' || status === 'VIP'
            ? 'pink'
            : 'blue'
  return <Badge tone={tone}>{status}</Badge>
}
export function Avatar({
  name,
  size = 'normal',
}: {
  name: string
  size?: 'normal' | 'large'
}) {
  return (
    <span
      className={`admin-avatar ${size === 'large' ? 'avatar-large' : ''}`}
      aria-hidden="true"
    >
      {name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((part) => part[0])
        .join('')
        .toUpperCase()}
    </span>
  )
}
export function SearchBox({
  value,
  onChange,
  placeholder = 'Search records…',
  label = 'Search records',
}: {
  value: string
  onChange: (value: string) => void
  placeholder?: string
  label?: string
}) {
  return (
    <label className="admin-search">
      <Icon name="search" size={18} />
      <span className="sr-only">{label}</span>
      <input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
      />
    </label>
  )
}
export function Field({
  label,
  children,
  error,
}: {
  label: string
  children: ReactNode
  error?: string
}) {
  return (
    <label className="admin-field">
      <span>{adminText(label)}</span>
      {adminContent(children)}
      {error && <small className="admin-error">{error}</small>}
    </label>
  )
}
export function EmptyState({
  title = 'Nothing here just yet.',
  description = 'Try changing your search or filters.',
  action,
  as: Heading = 'h3',
}: {
  title?: string
  description?: string
  action?: ReactNode
  as?: 'h1' | 'h3'
}) {
  return (
    <div className="admin-empty">
      <Icon name="search" size={28} />
      <Heading>{adminText(title)}</Heading>
      <p>{adminText(description)}</p>
      {action}
    </div>
  )
}
export function MetricCard({
  label,
  value,
  note,
  icon,
  tone = 'blue',
  onClick,
  active = false,
}: {
  label: string
  value: ReactNode
  note: string
  icon: IconName
  tone?: 'blue' | 'pink' | 'green' | 'amber'
  onClick?: () => void
  active?: boolean
}) {
  const content = (
    <>
      <span className={`metric-icon tone-${tone}`}>
        <Icon name={icon} size={21} />
      </span>
      <span className="metric-label">{adminText(label)}</span>
      <strong>{typeof value === 'string' && /^Loading(?:…|\.\.\.)$/.test(value) ? <span className="admin-skeleton-bar value" role="status" aria-label="Loading value" /> : value}</strong>
      <small>{adminText(note)}</small>
      {onClick && <span className="metric-hint">View queue</span>}
    </>
  )
  return onClick ? (
    <button
      type="button"
      className={`admin-metric ${active ? 'metric-active' : ''}`}
      onClick={onClick}
      aria-pressed={active}
    >
      {content}
    </button>
  ) : (
    <div className="admin-metric">{content}</div>
  )
}
export function IconButton({
  label,
  icon,
  ...props
}: Omit<ComponentPropsWithoutRef<'button'>, 'children'> & {
  label: string
  icon: IconName
}) {
  return (
    <button
      type="button"
      {...props}
      className={classNames('admin-icon-button', props.className)}
      aria-label={label}
      title={label}
    >
      <Icon name={icon} size={18} />
    </button>
  )
}
export function DetailList({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="admin-details">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{adminContent(value)}</dd>
        </div>
      ))}
    </dl>
  )
}
