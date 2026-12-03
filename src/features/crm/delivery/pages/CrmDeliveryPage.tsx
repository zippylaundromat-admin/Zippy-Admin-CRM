import { useSearchParams } from 'react-router-dom'
import { useState } from 'react'
import { Dialog } from '@/features/crm/components/CrmDialog'
import { CrmAssignRiderDialog } from '../CrmAssignRiderDialog'
import { Icon } from '@/components/ui/Icon'
import { useAdmin } from '@/features/admin/context/AdminContext'
import type { AdminOrder, DeliveryTask } from '@/types/admin'
import { displayDate } from '@/utils/date'
import { useCrm } from '../../context/CrmContext'
import { useCrmAccess } from '../../access/CrmAccessContext'
import { CrmPanel } from '../../components/CrmPrimitives'
import { inPeriod, matchesSearch } from '../../utils/filters'
import { CrmAssignmentEssentials } from './CrmAssignmentEssentials'
import { assignmentTime, completionTime } from './CrmAssignmentDetails'
import { useCrmRiders } from '../CrmRiderProvider'
import { CrmRiderBadge } from '../CrmRiderBadge'
import './crm-assignments.css'

type AssignmentTab = 'Ready' | 'Assigned' | 'Completed'
type AssignmentRow = { id: string; order: AdminOrder | undefined; task: DeliveryTask | undefined }

export function CrmDeliveryPage() {
  const [params, setParams] = useSearchParams()
  const linkedFrom = params.get('from') ?? '', linkedTo = params.get('to') ?? ''
  const admin = useAdmin(), crm = useCrm(), access = useCrmAccess(), riders = useCrmRiders()
  const [tab, setTab] = useState<AssignmentTab>(params.get('rider') ? 'Assigned' : 'Ready')
  const [kind, setKind] = useState('all'), [rider, setRider] = useState(params.get('rider') ?? 'all'), [status, setStatus] = useState('all'), [dateScope, setDateScope] = useState(params.get('rider') ? 'all' : 'period')
  const [pageState, setPageState] = useState({ key: '', page: 1 }), [pageSize, setPageSize] = useState(5)
  const [assignment, setAssignment] = useState<{ orderId: string; taskId: string } | null>(null)
  const [detailId, setDetailId] = useState<string | null>(null)
  const scoped = (branchId: string) => admin.branchId === 'all' || branchId === admin.branchId
  const orders = new Map(admin.state.orders.map(order => [order.id, order]))
  const agents = new Map(admin.state.agents.map(agent => [agent.id, agent]))
  const assignmentEligible = admin.state.orders.filter(order => scoped(order.branchId) && order.mode === 'Pickup & delivery' && ['Pending', 'Ready', 'Out for delivery'].includes(order.status)
    && !admin.state.deliveries.some(task => task.orderId === order.id && ['Scheduled', 'On route'].includes(task.status))
    && !(order.status === 'Pending' && admin.state.deliveries.some(task => task.orderId === order.id && task.kind === 'Pickup' && task.status === 'Completed')))
  const eligible = assignmentEligible.filter(order => (kind === 'all' || (order.status === 'Pending' ? 'Pickup' : 'Delivery') === kind)
    && matchesSearch(crm.search, order.id, order.snapshot.customer, order.snapshot.phone, order.snapshot.branch, order.snapshot.address))
  const tasks = admin.state.deliveries.filter(task => {
    const order = orders.get(task.orderId), agent = agents.get(task.agentId)
    return scoped(task.branchId) && (!linkedFrom || task.date >= linkedFrom) && (!linkedTo || task.date <= linkedTo) && (dateScope === 'all' || inPeriod(task.date, crm.from, crm.date)) && (kind === 'all' || task.kind === kind)
      && matchesSearch(crm.search, task.id, task.orderId, order?.snapshot.customer ?? '', order?.snapshot.phone ?? '', order?.snapshot.address ?? '', order?.snapshot.branch ?? '', agent?.name ?? '')
  })
  const groups: Record<AssignmentTab, AssignmentRow[]> = {
    Ready: eligible.map(order => ({ id: order.id, order, task: undefined })),
    Assigned: tasks.filter(task => task.status !== 'Completed' && (rider === 'all' || task.agentId === rider) && (status === 'all' || riders.statusFor(task) === status)).map(task => ({ id: task.id, order: orders.get(task.orderId), task })),
    Completed: tasks.filter(task => task.status === 'Completed' && (rider === 'all' || task.agentId === rider)).sort((a, b) => (completionTime(b) ?? b.date).localeCompare(completionTime(a) ?? a.date)).map(task => ({ id: task.id, order: orders.get(task.orderId), task })),
  }
  const rows = groups[tab]
  const pageKey = `${tab}-${kind}-${rider}-${status}-${dateScope}-${crm.search}-${crm.from}-${crm.date}-${admin.branchId}-${pageSize}`
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize)), page = Math.min(pageState.key === pageKey ? pageState.page : 1, pageCount)
  const visible = rows.slice((page - 1) * pageSize, page * pageSize)
  const order = orders.get(assignment?.orderId ?? ''), task = admin.state.deliveries.find(row => row.id === assignment?.taskId)
  const detail = [...groups.Ready, ...groups.Assigned, ...groups.Completed].find(row => row.id === detailId)
  const changeTab = (next: AssignmentTab) => { setTab(next); setStatus('all'); setRider('all') }
  const controls = (row: AssignmentRow) => <>
    {!row.task && row.order && access.can('delivery', 'manage') && <button type="button" className="crm-button crm-button-blue" onClick={() => setAssignment({ orderId: row.order!.id, taskId: '' })}>Assign {row.order.status === 'Pending' ? 'pickup' : 'delivery'}</button>}
    {row.task?.status === 'Scheduled' && !row.task.handover && access.can('delivery', 'manage') && <button type="button" className="crm-button crm-button-light" onClick={() => setAssignment({ orderId: row.task!.orderId, taskId: row.task!.id })}>Reassign rider</button>}
    {row.task?.status === 'Cancelled' && row.order && assignmentEligible.some(order => order.id === row.order!.id) && access.can('delivery', 'manage') && <button type="button" className="crm-button crm-button-blue" onClick={() => setAssignment({ orderId: row.order!.id, taskId: row.task!.id })}>Assign rider</button>}
  </>
  return <><CrmPanel className="crm-assignments" title="Rider assignments" >
    <div className="crm-assignments-tabs" role="group" aria-label="Assignment lists">{(['Ready', 'Assigned', 'Completed'] as const).map(value => <button key={value} type="button" aria-pressed={tab === value} onClick={() => changeTab(value)}>{value}<span>{groups[value].length}</span></button>)}</div>
    <div className="crm-assignments-filters">
      <label>Route type<select value={kind} onChange={event => setKind(event.target.value)}><option value="all">All routes</option><option>Pickup</option><option>Delivery</option></select></label>
      {tab !== 'Ready' && <><label>Rider<select value={rider} onChange={event => setRider(event.target.value)}><option value="all">All riders</option>{admin.state.agents.filter(agent => scoped(agent.branchId)).map(agent => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</select></label><label>Route dates<select value={dateScope} onChange={event => setDateScope(event.target.value)}><option value="period">Selected period above</option><option value="all">All dates</option></select></label></>}
      {tab === 'Assigned' && <label>Status<select value={status} onChange={event => setStatus(event.target.value)}><option value="all">All statuses</option>{['Pending', 'Accepted', 'Arrived', 'In Progress', 'Rejected', 'Rescheduled', 'Failed', 'Cancelled'].map(value => <option key={value}>{value}</option>)}</select></label>}
      <button type="button" className="crm-text-button" onClick={() => { setParams({}); setKind('all'); setRider('all'); setStatus('all'); setDateScope('period'); crm.setSearch('') }}>Clear filters</button>
    </div>
    {linkedFrom && linkedTo && <p className="crm-branch-notice">Leave conflict review: {displayDate(linkedFrom)}–{displayDate(linkedTo)}. Rider milestones remain read only.</p>}
    <div className="crm-assignments-caption"><span>{tab === 'Ready' ? 'Awaiting assignment · all dates' : 'Rider status · read only'}</span><span aria-live="polite">{rows.length} {tab === 'Ready' ? 'orders' : 'routes'}</span></div>
    <div className="crm-assignments-list" key={pageKey + '-' + page} aria-label={`${tab} assignments`}>
      {visible.length ? visible.map(row => {
        const routeKind = row.task?.kind ?? (row.order?.status === 'Pending' ? 'Pickup' : 'Delivery')
        const response = row.task ? riders.responses[row.task.id] : undefined
        const completedAt = row.task?.status === 'Completed' ? completionTime(row.task) : undefined
        return <article className="crm-assignments-row" key={row.id}>
          <button type="button" className="crm-assignment-summary" aria-label={`View assignment ${row.id}`} onClick={() => setDetailId(row.id)}>
            <span className="crm-assignments-order"><span className="crm-field-icon is-blue"><Icon name="receipt" size={18} /></span><span><strong>{row.order?.id ?? row.task?.orderId}</strong><small>{row.order?.snapshot.customer ?? 'Customer unavailable'}</small></span></span>
            <span className="crm-assignments-rider"><span className="crm-field-icon is-purple"><Icon name="users" size={18} /></span><span><strong>{row.task ? agents.get(row.task.agentId)?.name ?? 'Rider unavailable' : 'Awaiting rider'}</strong><small>{routeKind}{row.task ? ` · ${row.task.id}` : ` · ${row.order?.snapshot.branch ?? ''}`}</small>{response?.status === 'Rejected' && <small className="crm-rider-reason">{response.replacementId ? 'Reassigned' : `Rejected: ${response.reason}`}</small>}</span></span>
            <span className="crm-assignments-schedule"><span className="crm-field-icon is-amber"><Icon name="calendar" size={18} /></span><span><strong>{row.task ? displayDate(row.task.date) : `Due ${displayDate(row.order!.dueDate)}`}</strong><small>{row.task ? `${riders.routes[row.task.id]?.time ? riders.routes[row.task.id]!.time + ' IST · ' : ''}${row.task.window}` : riders.requestedSlot(row.order!.id) ? `${riders.requestedSlot(row.order!.id)!.date} · ${riders.requestedSlot(row.order!.id)!.time} IST requested` : 'Booking slot not recorded'}</small>{row.task && riders.routes[row.task.id]?.rescheduled && <small>New appointment: {riders.routes[row.task.id]!.rescheduled!.date} · {riders.routes[row.task.id]!.rescheduled!.time} IST</small>}{row.task?.status === 'Completed' && <small>Completed: {assignmentTime(completedAt)}</small>}</span></span>
            {row.task ? <CrmRiderBadge task={row.task} /> : <span className="crm-rider-status">Ready</span>}
            <span className="crm-assignments-expand">View <Icon name="eye" size={16} /></span>
          </button>
          {!row.task && access.can('delivery', 'manage') && <div className="crm-assignments-quick-action">{controls(row)}</div>}
        </article>
      }) : <div className="crm-assignments-empty"><strong>No {tab.toLowerCase()} {tab === 'Ready' ? 'orders' : 'routes'} for these filters.</strong><p>{tab === 'Ready' ? 'Eligible pickups and ready deliveries will appear here.' : 'Try All dates, a different branch or clear the search and filters.'}</p></div>}
    </div>
    <footer className="crm-assignments-pagination"><span aria-live="polite">{rows.length ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, rows.length)} of ${rows.length}` : '0 results'}</span><label>Per page<select value={pageSize} onChange={event => setPageSize(Number(event.target.value))}>{[5, 10, 20].map(size => <option key={size}>{size}</option>)}</select></label><div><button type="button" disabled={page === 1} aria-label="Previous assignments page" onClick={() => setPageState({ key: pageKey, page: page - 1 })}>‹</button><span>Page {page} of {pageCount}</span><button type="button" disabled={page === pageCount} aria-label="Next assignments page" onClick={() => setPageState({ key: pageKey, page: page + 1 })}>›</button></div></footer>
  </CrmPanel>
    {detail && <Dialog title={`${detail.order?.id ?? detail.id} · Route details`} className="crm-dialog crm-record-popup" onClose={() => setDetailId(null)}><CrmAssignmentEssentials order={detail.order} {...(detail.task ? { task: detail.task } : {})}>{controls(detail)}</CrmAssignmentEssentials></Dialog>}
    {assignment && order && <CrmAssignRiderDialog order={order} {...(task ? { task } : {})} onClose={() => setAssignment(null)} onAssigned={() => { setDetailId(null); changeTab('Assigned'); setDateScope('all') }} />}
  </>
}
