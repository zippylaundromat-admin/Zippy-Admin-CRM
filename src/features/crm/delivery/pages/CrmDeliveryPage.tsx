import { useState } from 'react'
import { Icon } from '@/components/ui/Icon'
import { useAdmin } from '@/features/admin/context/AdminContext'
import type { AdminOrder, DeliveryTask } from '@/types/admin'
import { dayKey, shiftDay, makeId, displayDate } from '@/utils/date'
import { useCrm } from '../../context/CrmContext'
import { useCrmAccess } from '../../access/CrmAccessContext'
import { CrmPanel } from '../../components/CrmPrimitives'
import { CrmWorkflowDialog } from '../../operations/components/CrmWorkflowDialog'
import { inPeriod, matchesSearch } from '../../utils/filters'
import { CrmAssignmentEssentials } from './CrmAssignmentEssentials'
import { assignmentTime, completionTime } from './CrmAssignmentDetails'
import { useCrmRiders, windowForTime } from '../CrmRiderProvider'
import { CrmRiderBadge } from '../CrmRiderBadge'
import { CrmStatusDialog } from '../../orders/components/CrmStatusDialog'
import './crm-assignments.css'

type AssignmentTab = 'Ready' | 'Assigned' | 'Completed'
type AssignmentRow = { id: string; order: AdminOrder | undefined; task: DeliveryTask | undefined }

export function CrmDeliveryPage() {
  const admin = useAdmin(), crm = useCrm(), access = useCrmAccess(), riders = useCrmRiders()
  const [tab, setTab] = useState<AssignmentTab>('Ready')
  const [kind, setKind] = useState('all'), [rider, setRider] = useState('all'), [status, setStatus] = useState('all'), [dateScope, setDateScope] = useState('period')
  const [pageState, setPageState] = useState({ key: '', page: 1 }), [pageSize, setPageSize] = useState(5)
  const [assignment, setAssignment] = useState<{ orderId: string; taskId: string } | null>(null)
  const [attempt, setAttempt] = useState<{ id: string; action: 'fail' | 'cancel' } | null>(null)
  const [rejectId, setRejectId] = useState<string | null>(null), [progressId, setProgressId] = useState<string | null>(null), [responseError, setResponseError] = useState('')
  const [rescheduleId, setRescheduleId] = useState<string | null>(null)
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
    return scoped(task.branchId) && (dateScope === 'all' || inPeriod(task.date, crm.from, crm.date)) && (kind === 'all' || task.kind === kind)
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
  const requested = assignment ? riders.requestedSlot(assignment.orderId) : undefined
  const rescheduleTask = admin.state.deliveries.find(task => task.id === rescheduleId)
  const progressOrder = orders.get(progressId ?? ''), progressTask = admin.state.deliveries.find(task => task.orderId === progressId && ['Scheduled', 'On route'].includes(task.status))
  const changeTab = (next: AssignmentTab) => { setTab(next); setStatus('all'); setRider('all') }
  const controls = (row: AssignmentRow) => <>
    {!row.task && row.order && access.can('delivery', 'manage') && <button type="button" className="crm-button crm-button-blue" onClick={() => setAssignment({ orderId: row.order!.id, taskId: '' })}>Assign {row.order.status === 'Pending' ? 'pickup' : 'delivery'}</button>}
    {row.task && access.can('delivery', 'manage') && <div className="crm-rider-controls">
      {riders.statusFor(row.task) === 'Pending' && <div className="crm-rider-response"><small>Simulate rider response</small><button type="button" className="crm-rider-accept" onClick={() => setResponseError(riders.respond(row.task!.id, 'Accepted') ?? '')}>Accept</button><button type="button" className="crm-rider-reject" onClick={() => setRejectId(row.task!.id)}>Reject</button></div>}
      {riders.statusFor(row.task) === 'Accepted' && <button type="button" className="crm-button crm-button-blue" onClick={() => setProgressId(row.task!.orderId)}>Start route</button>}
      {row.task.status === 'On route' && <button type="button" className="crm-button crm-button-blue" onClick={() => setProgressId(row.task!.orderId)}>{!row.task.handover ? riders.routes[row.task.id]?.arrivedAt ? 'Confirm handover' : 'Mark Arrived' : row.task.kind === 'Pickup' ? 'Confirm branch receipt' : 'Complete delivery'}</button>}
      {row.task.status === 'Cancelled' && ['Rejected', 'Rescheduled'].includes(riders.statusFor(row.task)) && !riders.responses[row.task.id]?.replacementId && !riders.routes[row.task.id]?.rescheduled?.replacementId && row.order && assignmentEligible.some(order => order.id === row.order!.id) && <button type="button" className="crm-button crm-button-blue" onClick={() => setAssignment({ orderId: row.task!.orderId, taskId: row.task!.id })}>Reassign rider</button>}
      {['Scheduled', 'On route'].includes(row.task.status) && !row.task.handover && <details className="crm-rider-more"><summary>More options</summary><div className="crm-operation-actions"><button type="button" onClick={() => setRescheduleId(row.task!.id)}>Reschedule</button>{row.task.status === 'Scheduled' && <button type="button" onClick={() => setAssignment({ orderId: row.task!.orderId, taskId: row.task!.id })}>Reassign</button>}<button type="button" onClick={() => setAttempt({ id: row.task!.id, action: 'fail' })}>Failed attempt</button><button type="button" onClick={() => setAttempt({ id: row.task!.id, action: 'cancel' })}>Cancel route</button></div></details>}
    </div>}
  </>
  return <><CrmPanel className="crm-assignments" title="Rider assignments" subtitle="Assign a rider, simulate their response and follow the handover to completion.">
    <div className="crm-assignments-tabs" role="group" aria-label="Assignment lists">{(['Ready', 'Assigned', 'Completed'] as const).map(value => <button key={value} type="button" aria-pressed={tab === value} onClick={() => changeTab(value)}>{value}<span>{groups[value].length}</span></button>)}</div>
    <div className="crm-assignments-filters">
      <label>Route type<select value={kind} onChange={event => setKind(event.target.value)}><option value="all">All routes</option><option>Pickup</option><option>Delivery</option></select></label>
      {tab !== 'Ready' && <><label>Rider<select value={rider} onChange={event => setRider(event.target.value)}><option value="all">All riders</option>{admin.state.agents.filter(agent => scoped(agent.branchId)).map(agent => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</select></label><label>Route dates<select value={dateScope} onChange={event => setDateScope(event.target.value)}><option value="period">Selected period above</option><option value="all">All dates</option></select></label></>}
      {tab === 'Assigned' && <label>Status<select value={status} onChange={event => setStatus(event.target.value)}><option value="all">All statuses</option>{['Pending', 'Accepted', 'Arrived', 'In Progress', 'Rejected', 'Rescheduled', 'Failed', 'Cancelled'].map(value => <option key={value}>{value}</option>)}</select></label>}
      <button type="button" className="crm-text-button" onClick={() => { setKind('all'); setRider('all'); setStatus('all'); setDateScope('period'); crm.setSearch('') }}>Clear filters</button>
    </div>
    <div className="crm-assignments-caption"><span>{tab === 'Ready' ? 'Eligible orders across all dates. Search and branch filters above apply.' : 'Simulated responses stay in this CRM session. Open a row for rider actions and proof.'}</span><span aria-live="polite">{rows.length} {tab === 'Ready' ? 'orders' : 'routes'}</span></div>
    {responseError && <p className="crm-error" role="alert">{responseError}</p>}
    <div className="crm-assignments-list" key={pageKey + '-' + page} aria-label={`${tab} assignments`}>
      {visible.length ? visible.map(row => {
        const routeKind = row.task?.kind ?? (row.order?.status === 'Pending' ? 'Pickup' : 'Delivery')
        const response = row.task ? riders.responses[row.task.id] : undefined
        const completedAt = row.task?.status === 'Completed' ? completionTime(row.task) : undefined
        return <article className="crm-assignments-row" key={row.id}>
          <details name="crm-assignment-details"><summary>
            <span className="crm-assignments-order"><span className="crm-field-icon is-blue"><Icon name="receipt" size={18} /></span><span><strong>{row.order?.id ?? row.task?.orderId}</strong><small>{row.order?.snapshot.customer ?? 'Customer unavailable'}</small></span></span>
            <span className="crm-assignments-rider"><span className="crm-field-icon is-purple"><Icon name="users" size={18} /></span><span><strong>{row.task ? agents.get(row.task.agentId)?.name ?? 'Rider unavailable' : 'Awaiting rider'}</strong><small>{routeKind}{row.task ? ` · ${row.task.id}` : ` · ${row.order?.snapshot.branch ?? ''}`}</small>{response?.status === 'Rejected' && <small className="crm-rider-reason">{response.replacementId ? 'Reassigned' : `Rejected: ${response.reason}`}</small>}</span></span>
            <span className="crm-assignments-schedule"><span className="crm-field-icon is-amber"><Icon name="calendar" size={18} /></span><span><strong>{row.task ? displayDate(row.task.date) : `Due ${displayDate(row.order!.dueDate)}`}</strong><small>{row.task ? `${riders.routes[row.task.id]?.time ? riders.routes[row.task.id]!.time + ' IST · ' : ''}${row.task.window}` : riders.requestedSlot(row.order!.id) ? `${riders.requestedSlot(row.order!.id)!.date} · ${riders.requestedSlot(row.order!.id)!.time} IST requested` : 'Booking slot not recorded'}</small>{row.task && riders.routes[row.task.id]?.rescheduled && <small>New appointment: {riders.routes[row.task.id]!.rescheduled!.date} · {riders.routes[row.task.id]!.rescheduled!.time} IST</small>}{row.task?.status === 'Completed' && <small>Completed: {assignmentTime(completedAt)}</small>}</span></span>
            {row.task ? <CrmRiderBadge task={row.task} /> : <span className="crm-rider-status">Ready</span>}
            <span className="crm-assignments-expand">View Details <span aria-hidden="true">⌄</span></span>
          </summary><CrmAssignmentEssentials order={row.order} {...(row.task ? { task: row.task } : {})}>{controls(row)}</CrmAssignmentEssentials></details>
          {!row.task && access.can('delivery', 'manage') && <div className="crm-assignments-quick-action">{controls(row)}</div>}
        </article>
      }) : <div className="crm-assignments-empty"><strong>No {tab.toLowerCase()} {tab === 'Ready' ? 'orders' : 'routes'} for these filters.</strong><p>{tab === 'Ready' ? 'Eligible pickups and ready deliveries will appear here.' : 'Try All dates, a different branch or clear the search and filters.'}</p></div>}
    </div>
    <footer className="crm-assignments-pagination"><span aria-live="polite">{rows.length ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, rows.length)} of ${rows.length}` : '0 results'}</span><label>Per page<select value={pageSize} onChange={event => setPageSize(Number(event.target.value))}>{[5, 10, 20].map(size => <option key={size}>{size}</option>)}</select></label><div><button type="button" disabled={page === 1} aria-label="Previous assignments page" onClick={() => setPageState({ key: pageKey, page: page - 1 })}>‹</button><span>Page {page} of {pageCount}</span><button type="button" disabled={page === pageCount} aria-label="Next assignments page" onClick={() => setPageState({ key: pageKey, page: page + 1 })}>›</button></div></footer>
  </CrmPanel>
    {assignment && order && <CrmWorkflowDialog title={task ? 'Reassign rider' : 'Assign a rider'} description={`${order.id} · ${order.snapshot.branch}. Rider branch, availability, capacity and duplicate assignments are validated.`} onClose={() => setAssignment(null)} fields={[{ key: 'rider', label: 'Rider', type: 'select', value: task?.status === 'Scheduled' ? task.agentId : '', options: [{ value: '', label: 'Choose a rider' }, ...admin.state.agents.filter(agent => agent.branchId === order.branchId && agent.status === 'Available' && (!task || riders.statusFor(task) !== 'Rejected' || agent.id !== task.agentId)).map(agent => ({ value: agent.id, label: `${agent.name} · capacity ${agent.capacity}` }))] }, { key: 'date', label: 'Route date', type: 'date', value: task?.status === 'Scheduled' && task.date >= dayKey() ? task.date : requested && requested.date >= dayKey() && requested.date <= shiftDay(dayKey(), 14) ? requested.date : shiftDay(dayKey(), 1), min: dayKey(), max: shiftDay(dayKey(), 14) }, { key: 'time', label: 'Route time (IST)', type: 'time', min: '09:00', max: '19:59', value: task?.status === 'Scheduled' ? riders.routes[task.id]?.time ?? '09:00' : requested?.time ?? '09:00' }, { key: 'notes', label: 'Rider notes', type: 'textarea', required: false, value: task?.notes ?? '' }]} onSubmit={values => { const result = task?.status === 'Scheduled' ? riders.assignRoute({ type: 'reassign', id: task.id, agentId: values['rider']!, date: values['date']!, window: windowForTime(values['time']!), notes: values['notes']! }, values['time']!) : riders.assignRoute({ type: 'assign', id: makeId('CRM-ROUTE'), orderId: order.id, kind: task?.kind ?? (order.status === 'Pending' ? 'Pickup' : 'Delivery'), agentId: values['rider']!, date: values['date']!, window: windowForTime(values['time']!), notes: values['notes']! }, values['time']!); if (!result.error) { changeTab('Assigned'); setDateScope('all'); setResponseError('') } return result.error }} />}
    {attempt && <CrmWorkflowDialog title={attempt.action === 'fail' ? 'Record failed attempt' : 'Cancel route assignment'} description="A reason is required. Verified customer handovers cannot be reversed." fields={[{ key: 'reason', label: 'Reason', type: 'textarea' }]} onClose={() => setAttempt(null)} onSubmit={values => admin.operate({ type: 'deliveryAction', id: attempt.id, action: attempt.action, reason: values['reason']!, allowDue: false }).error} />}
    {rejectId && <CrmWorkflowDialog title="Simulate rider rejection" description="The rider must give a reason. The order will be released for reassignment." submitLabel="Reject assignment" fields={[{ key: 'reason', label: 'Rejection reason', type: 'textarea' }]} onClose={() => setRejectId(null)} onSubmit={values => riders.respond(rejectId, 'Rejected', values['reason'] ?? '')} />}
    {progressOrder && progressTask && <CrmStatusDialog key={`${progressOrder.id}-${progressTask.status}-${!!progressTask.handover}-${!!riders.routes[progressTask.id]?.arrivedAt}`} order={progressOrder} action="advance" onClose={() => setProgressId(null)} />}
    {rescheduleId && rescheduleTask && <CrmWorkflowDialog title="Reschedule appointment" description="The current attempt is released. Its history is retained; assign a rider from Ready for the new appointment." submitLabel="Save new appointment" fields={[{ key: 'date', label: 'New date', type: 'date', value: shiftDay(dayKey(), 1), min: dayKey(), max: shiftDay(dayKey(), 14) }, { key: 'time', label: 'New time (IST)', type: 'time', value: '09:00', min: '09:00', max: '19:59' }, { key: 'reason', label: 'Reschedule reason', type: 'textarea' }]} onClose={() => setRescheduleId(null)} onSubmit={values => { const error = riders.reschedule(rescheduleId, values['date']!, values['time']!, values['reason']!); if (!error) changeTab('Ready'); return error }} />}
  </>
}
