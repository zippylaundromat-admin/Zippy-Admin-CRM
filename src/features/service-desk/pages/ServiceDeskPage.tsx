import { AdminSkeleton } from '@/components/admin/Primitives'
import { KycVerification } from '../components/KycVerification'
import { AdvanceServiceDesk } from '../components/AdvanceServiceDesk'
import { useEffect, useState } from 'react'
import { Link, NavLink, useNavigate, useParams } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { PageHeading, Panel, MetricCard, SearchBox, StatusBadge, EmptyState } from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { Button } from '@/components/ui/Button'
import { useServiceDesk } from '../context/ServiceDeskContext'
import { queues, type Queue, type DeskRecord } from '../types'
import { RequestDialog } from '../components/RequestDialog'
import { CreateIssueDialog } from '../components/CreateIssueDialog'
import { registerAdminRefresh } from '@/features/admin/context/adminRefreshRegistry'
export function ServiceDeskPage() {
  const { kind = 'support', id } = useParams(), navigate = useNavigate(), admin = useAdmin(), desk = useServiceDesk()
  const [query, setQuery] = useState(''), [status, setStatus] = useState('all'), [create, setCreate] = useState(false)
  useEffect(() => kind === 'advances' || kind === 'kyc' ? undefined : registerAdminRefresh(desk.refresh), [desk.refresh, kind])
  if (!Object.hasOwn(queues, kind)) return <EmptyState as="h1" title="This queue isn’t available." action={<Link to="/service-desk">Open service desk</Link>} />
  const queue = kind as Queue, config = queues[queue]
  const effectiveStatus = (config.states as readonly string[]).includes(status) ? status : 'all'
  const scoped = desk.records.filter(row => (admin.branchId === 'all' || row.branchId === admin.branchId))
  const rows = scoped.filter(row => row.queue === queue && (effectiveStatus === 'all' || effectiveStatus === row.status) && `${row.id} ${row.person} ${row.orderId} ${row.subject} ${row.detail}`.toLowerCase().includes(query.trim().toLowerCase()))
  const selected = id ? scoped.find(row => row.id === id && row.queue === queue) : undefined
  const pending = (row: DeskRecord) => ['Open', 'In progress', 'Unread', 'Pending', 'Requested', 'Acknowledged', 'Approved', 'Processing'].includes(row.status)
  const columns: Column<DeskRecord>[] = [
    { key: 'id', label: 'Request', render: row => <Link className="admin-record-link" to={`/service-desk/${queue}/${row.id}`}><strong>{row.id}</strong><small>{row.subject}</small></Link> },
    { key: 'person', label: queue === 'kyc' || queue === 'advances' ? 'Staff member' : 'Customer', render: row => row.person, sortValue: row => row.person },
    { key: 'branch', label: 'Branch', render: row => admin.state.branches.find(branch => branch.id === row.branchId)?.name ?? row.branchId },
    { key: 'order', label: 'Order / reference', render: row => row.orderId ? <Link to={`/orders/${row.orderId}`}>{row.orderId}</Link> : row.subject },
    { key: 'status', label: 'Status', render: row => <StatusBadge status={row.status} />, sortValue: row => row.status },
    { key: 'action', label: 'Action', render: row => <Link className="desk-review-link" to={`/service-desk/${queue}/${row.id}`}>View record</Link> },
  ]
  return <>
    <PageHeading eyebrow="CUSTOMER & PARTNER OPERATIONS" title="Service desk" description="Branch-scoped requests and customer feedback from Supabase." actions={<Button onClick={() => setCreate(true)}>Report order issue</Button>} />
    <div className="desk-metrics">
      <MetricCard label="Awaiting attention" value={desk.loading ? 'Loading…' : scoped.filter(pending).length} note="Loaded customer queues" icon="clock" tone="pink" />
      <MetricCard label="Customer care" value={desk.loading ? 'Loading…' : scoped.filter(row => ['support', 'reviews', 'privacy'].includes(row.queue) && pending(row)).length} note="Issues, feedback and privacy" icon="users" />
      <MetricCard label="Staff requests" value="See queues" note="KYC and advances load in their dedicated live views" icon="shield" tone="pink" />
    </div>
    <nav className="desk-queues" aria-label="Service desk queues">{(Object.keys(queues) as Queue[]).map(key => <NavLink key={key} to={`/service-desk/${key}`} onClick={() => { setQuery(''); setStatus('all') }} className={queue === key ? 'is-active' : ''}>{queues[key].title}{key !== 'advances' && <span>{scoped.filter(row => row.queue === key && pending(row)).length}</span>}</NavLink>)}</nav>
    {queue === 'advances' ? <AdvanceServiceDesk embedded {...(id ? { selectedId: id } : {})} onOpen={recordId => navigate(`/service-desk/advances/${recordId}`)} onClose={() => navigate('/service-desk/advances')} /> : queue === 'kyc' ? <KycVerification selectedId={id} onOpen={recordId => navigate(`/service-desk/kyc/${recordId}`)} onClose={() => navigate('/service-desk/kyc')} /> : <Panel title={config.title} description={config.description}>
      {queue === 'referrals' && <p role="status" className="admin-callout">The current referral SELECT grant omits branch and participant IDs. Branch-safe referral review requires a secured directory RPC; totals are withheld until that access is available.</p>}
      <div className="desk-filters"><SearchBox label={`Search ${config.title}`} value={query} onChange={setQuery} placeholder="Search name, order or request…" /><label>Status<select value={effectiveStatus} onChange={event => setStatus(event.target.value)}><option value="all">All statuses</option>{config.states.map(value => <option key={value}>{value}</option>)}</select></label></div>
      {desk.error && <p role="alert" className="admin-form-error">{desk.error}</p>}
      {desk.loading ? <AdminSkeleton variant="table" /> : <DataTable<DeskRecord> key={`${queue}-${query}-${effectiveStatus}-${admin.branchId}`} rows={rows} columns={columns} label={config.title} />}
      {id && !selected && <p role="status" className="admin-callout">This request is unavailable in the selected branch. <Link to={`/service-desk/${queue}`}>Return to the queue</Link> or change the branch selector.</p>}
    </Panel>}
    {queue !== 'kyc' && selected && <RequestDialog key={selected.id} record={selected} onClose={() => navigate(`/service-desk/${queue}`)} />}
    {create && <CreateIssueDialog onClose={() => setCreate(false)} />}
  </>
}
