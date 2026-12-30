import { CrmSkeleton } from '@/features/crm/components/CrmPrimitives'
import { useSearchParams } from 'react-router-dom'
import { useRef, useState } from 'react'
import { updateDeliveryTask } from '@/features/delivery/data/deliveryRepository'
import { Dialog } from '@/features/crm/components/CrmDialog'
import { CrmAssignRiderDialog } from '../CrmAssignRiderDialog'
import { Icon } from '@/components/ui/Icon'
import { useAdmin } from '@/features/admin/context/AdminContext'
import type { AdminOrder, DeliveryTask } from '@/types/admin'
import { displayDate } from '@/utils/date'
import { useCrm } from '../../context/CrmContext'
import { useCrmAccess } from '../../access/CrmAccessContext'
import { CrmBadge, CrmPanel } from '../../components/CrmPrimitives'
import { inPeriod, matchesSearch } from '../../utils/filters'
import { CrmAssignmentEssentials } from './CrmAssignmentEssentials'
import { assignmentTime, completionTime } from './CrmAssignmentDetails'
import { useCrmRiders } from '../CrmRiderProvider'
import { CrmRiderBadge } from '../CrmRiderBadge'
import './crm-assignments.css'

type AssignmentTab = 'Ready' | 'Assigned' | 'Completed' | 'All Riders'
type AssignmentRow = { id: string; order: AdminOrder | undefined; task: DeliveryTask | undefined; tasks: DeliveryTask[] }

export function CrmDeliveryPage() {
  const [params, setParams] = useSearchParams()
  const linkedFrom = params.get('from') ?? '', linkedTo = params.get('to') ?? ''
  const linkedOrder = params.get('order') ?? ''
  const admin = useAdmin(), crm = useCrm(), access = useCrmAccess(), riders = useCrmRiders()
  const [tab, setTab] = useState<AssignmentTab>(params.get('rider') ? 'Assigned' : 'Ready')
  const [kind, setKind] = useState('all'), [rider, setRider] = useState(params.get('rider') ?? 'all'), [status, setStatus] = useState('all')
  const [riderQuery, setRiderQuery] = useState(''), [riderAvailability, setRiderAvailability] = useState('all'), [riderBranch, setRiderBranch] = useState('all')
  const [pageState, setPageState] = useState({ key: '', page: 1 }), [pageSize, setPageSize] = useState(5)
  const [assignment, setAssignment] = useState<{ orderId: string; taskId: string } | null>(null)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [receiving, setReceiving] = useState(false)
  const receiptInFlight = useRef(false)
  async function receivePickup(task: DeliveryTask) {
    if (receiptInFlight.current) return
    receiptInFlight.current = true
    setReceiving(true)
    try {
      await updateDeliveryTask(task, 'branch_receive', 'Pickup received at the assigned branch')
      await riders.refreshAssignment(task.backendOrderId)
      admin.notify('Pickup received at the branch.')
    } catch (error) {
      await riders.refreshAssignment(task.backendOrderId)
      admin.notify(error instanceof Error ? error.message : 'Unable to record the branch receipt.')
    } finally {
      receiptInFlight.current = false
      setReceiving(false)
    }
  }
  const scoped = (branchId: string) => admin.branchId === 'all' || branchId === admin.branchId
  const orders = new Map(admin.state.orders.map(order => [order.id, order]))
  const agents = new Map(admin.state.agents.map(agent => [agent.id, agent]))
  const acceptedForRider = (order: AdminOrder) => ['confirmed', 'scheduled', 'ready', 'out_for_delivery'].includes(order.processingStatus ?? '')
  const pickupOrderProgress = (order: AdminOrder) => ['confirmed', 'scheduled', 'picked_up', 'received', 'cleaning', 'quality_check', 'ready', 'out_for_delivery'].includes(order.processingStatus ?? '')
  const assignmentEligible = admin.state.orders.filter(order => {
    if (!scoped(order.branchId) || order.mode !== 'Pickup & delivery' || (linkedOrder && order.id !== linkedOrder)) return false
    if (!acceptedForRider(order)) return false
    const active = admin.state.deliveries.some(task => task.orderId === order.id && !!task.agentId && ['Scheduled', 'On route'].includes(task.status))
    if (active) return false
    if (order.status === 'Pending') return !admin.state.deliveries.some(task => task.orderId === order.id && task.kind === 'Pickup' && task.status === 'Completed')
    return order.status === 'Ready'
  })
  const eligible = assignmentEligible.filter(order => (kind === 'all' || (order.status === 'Pending' ? 'Pickup' : 'Delivery') === kind)
    && inPeriod(riders.requestedSlot(order.id)?.date ?? order.dueDate, crm.from, crm.date)
    && matchesSearch(crm.search, order.id, order.orderNumber ?? '', order.serviceName, order.creatorName ?? '', order.status, order.processingStatus ?? '', order.snapshot.customer, order.snapshot.phone, order.snapshot.branch, order.snapshot.address))
  const tasks = admin.state.deliveries.filter(task => {
    const order = orders.get(task.orderId)
    const visiblePickup = task.kind === 'Pickup' && !!order && pickupOrderProgress(order)
    const visibleReservedDrop = task.kind === 'Delivery' && riders.statusFor(task) === 'Awaiting Ready'
    const visibleCompleted = task.status === 'Completed'
    return !!task.agentId && !!order && (acceptedForRider(order) || visiblePickup || visibleReservedDrop || visibleCompleted) && scoped(task.branchId) && (!linkedFrom || task.date >= linkedFrom) && (!linkedTo || task.date <= linkedTo)
  })
  const groupedRoutes = (source: DeliveryTask[]) => {
    const grouped = new Map<string, DeliveryTask[]>()
    source.forEach(route => {
      const key = `${route.orderId}:${route.agentId}`
      grouped.set(key, [...(grouped.get(key) ?? []), route])
    })
    return [...grouped.values()].map(routes => {
      const ordered = [...routes].sort((a, b) => (a.kind === 'Pickup' ? -1 : 1) - (b.kind === 'Pickup' ? -1 : 1))
      return { id: ordered[0]!.id, order: orders.get(ordered[0]!.orderId), task: ordered[0], tasks: ordered }
    })
  }
  const grouped = groupedRoutes(tasks).map(row => {
    const routes = row.tasks.filter(route => kind === 'all' || route.kind === kind)
    return { ...row, task: routes[0], tasks: routes }
  }).filter(row => row.tasks.length > 0 && (rider === 'all' || row.tasks.some(route => route.agentId === rider))
    && matchesSearch(crm.search, row.id, row.order?.orderNumber ?? '', row.order?.serviceName ?? '', row.order?.creatorName ?? '', row.order?.status ?? '', row.order?.processingStatus ?? '', row.order?.snapshot.customer ?? '', row.order?.snapshot.phone ?? '', row.order?.snapshot.address ?? '', row.order?.snapshot.branch ?? '', ...row.tasks.flatMap(route => [route.id, route.orderId, route.kind, route.date, route.window, riders.statusFor(route), agents.get(route.agentId)?.name ?? '', agents.get(route.agentId)?.phone ?? ''])))
  const latestCompletion = (row: AssignmentRow) => row.tasks.reduce((latest, route) => {
    const at = completionTime(route) ?? route.date
    return at > latest ? at : latest
  }, '')
  const groups: Record<Exclude<AssignmentTab, 'All Riders'>, AssignmentRow[]> = {
    Ready: eligible.map(order => ({ id: order.id, order, task: undefined, tasks: [] })),
    Assigned: grouped.filter(row => row.tasks.some(route => route.status !== 'Completed' && inPeriod(route.date, crm.from, crm.date)) && (status === 'all' || row.tasks.some(route => route.status !== 'Completed' && riders.statusFor(route) === status))),
    Completed: grouped.filter(row => row.tasks.length > 0 && row.tasks.every(route => route.status === 'Completed') && inPeriod(latestCompletion(row) || row.task?.date || '', crm.from, crm.date)).sort((a, b) => latestCompletion(b).localeCompare(latestCompletion(a))),
  }
  const allRiders = admin.state.agents.filter(agent => scoped(agent.branchId)
    && (riderAvailability === 'all' || agent.status === riderAvailability)
    && (riderBranch === 'all' || agent.branchId === riderBranch)
    && matchesSearch(riderQuery, agent.name, agent.phone, agent.status, agent.branchName ?? '', agent.branchId)
    && matchesSearch(crm.search, agent.name, agent.phone, agent.status, agent.branchName ?? '', agent.branchId))
  const rows = tab === 'All Riders' ? [] : groups[tab]
  const resultCount = tab === 'All Riders' ? allRiders.length : rows.length
  const pageKey = `${tab}-${kind}-${rider}-${status}-${riderQuery}-${riderAvailability}-${riderBranch}-${linkedOrder}-${crm.range}-${crm.search}-${crm.from}-${crm.date}-${admin.branchId}-${pageSize}`
  const pageCount = Math.max(1, Math.ceil(resultCount / pageSize)), page = Math.min(pageState.key === pageKey ? pageState.page : 1, pageCount)
  const visible = rows.slice((page - 1) * pageSize, page * pageSize)
  const visibleRiders = allRiders.slice((page - 1) * pageSize, page * pageSize)
  const order = orders.get(assignment?.orderId ?? ''), task = admin.state.deliveries.find(row => row.id === assignment?.taskId)
  const exactDetailTask = admin.state.deliveries.find(row => row.id === detailId && scoped(row.branchId))
  const detailOrder = orders.get(exactDetailTask?.orderId ?? detailId ?? '')
  const detailTask = exactDetailTask ?? (detailOrder && admin.state.deliveries.find(row =>
    row.orderId === detailOrder.id && row.agentId && scoped(row.branchId) &&
    (row.status === 'Scheduled' || row.status === 'On route')))
  const detail: AssignmentRow | undefined = detailId && detailOrder && scoped(detailOrder.branchId)
    ? { id: detailId, order: detailOrder, task: detailTask, tasks: detailTask ? [detailTask] : [] }
    : undefined
  const changeTab = (next: AssignmentTab) => { setTab(next); setStatus('all'); setRider('all') }
  const controls = (row: AssignmentRow) => <>
    {row.task?.backendId && row.task.kind === 'Pickup' && row.task.status === 'On route' && row.task.handover && access.can('delivery', 'manage', row.task.branchId) && <button type="button" className="crm-button crm-button-blue" disabled={receiving || row.task.branchReceiptReady === false} onClick={() => void receivePickup(row.task!)}>{row.task.branchReceiptReady === false ? 'Awaiting branch handover photo' : 'Confirm branch receipt'}</button>}
    {!row.task && row.order && access.can('delivery', 'manage', row.order.branchId) && <button type="button" className="crm-button crm-button-blue" onClick={() => setAssignment({ orderId: row.order!.id, taskId: '' })}>Assign {row.order.status === 'Pending' ? 'pickup' : 'delivery'}</button>}
    {row.task?.status === 'Scheduled' && !row.task.handover && access.can('delivery', 'manage', row.task.branchId) && <button type="button" className="crm-button crm-button-light" onClick={() => setAssignment({ orderId: row.task!.orderId, taskId: row.task!.id })}>Reassign rider</button>}
    {row.task?.status === 'Cancelled' && row.order && assignmentEligible.some(order => order.id === row.order!.id) && access.can('delivery', 'manage', row.order.branchId) && <button type="button" className="crm-button crm-button-blue" onClick={() => setAssignment({ orderId: row.order!.id, taskId: row.task!.id })}>Assign rider</button>}
  </>
  return <><CrmPanel className="crm-assignments" title="Rider assignments" >
    {!riders.deliveryReady && riders.deliveryError && <p className="crm-error" role="alert">{riders.deliveryError}</p>}
    <div className="crm-assignments-tabs" role="group" aria-label="Assignment lists">{(['Ready', 'Assigned', 'Completed', 'All Riders'] as const).map(value => <button key={value} type="button" aria-pressed={tab === value} onClick={() => changeTab(value)}>{value}<span>{value === 'All Riders' ? allRiders.length : groups[value].length}</span></button>)}</div>
    {tab === 'All Riders' ? <div className="crm-rider-directory-filters">
      <label>Search riders<input value={riderQuery} onChange={event => setRiderQuery(event.target.value)} placeholder="Name or mobile" /></label>
      <label>Status<select value={riderAvailability} onChange={event => setRiderAvailability(event.target.value)}><option value="all">All statuses</option><option value="Available">Available</option><option value="Off duty">Off duty</option></select></label>
      <label>Branch<select value={riderBranch} onChange={event => setRiderBranch(event.target.value)}><option value="all">All branches</option>{admin.state.branches.filter(branch => scoped(branch.id)).map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
      <button type="button" className="crm-text-button" onClick={() => { setRiderQuery(''); setRiderAvailability('all'); setRiderBranch('all'); crm.setSearch('') }}>Clear filters</button>
    </div> : <div className="crm-assignments-filters">
      <label>Route type<select value={kind} onChange={event => setKind(event.target.value)}><option value="all">All routes</option><option>Pickup</option><option>Delivery</option></select></label>
      {tab !== 'Ready' && <label>Rider<select value={rider} onChange={event => setRider(event.target.value)}><option value="all">All riders</option>{admin.state.agents.filter(agent => scoped(agent.branchId)).map(agent => <option key={agent.id} value={agent.id}>{agent.name}</option>)}</select></label>}
      {tab === 'Assigned' && <label>Status<select value={status} onChange={event => setStatus(event.target.value)}><option value="all">All statuses</option>{['Pending', 'Awaiting Ready', 'Accepted', 'Arrived', 'In Progress', 'Customer handover', 'Awaiting branch receipt', 'Rejected', 'Rescheduled', 'Failed', 'Cancelled'].map(value => <option key={value}>{value}</option>)}</select></label>}
      <button type="button" className="crm-text-button" onClick={() => { setParams({}); setKind('all'); setRider('all'); setStatus('all'); crm.setSearch('') }}>Clear filters</button>
    </div>}
    {linkedFrom && linkedTo && <p className="crm-branch-notice">Leave conflict review: {displayDate(linkedFrom)}–{displayDate(linkedTo)}. Rider milestones remain read only.</p>}
    <div className="crm-assignments-caption"><span>{tab === 'Ready' ? 'Awaiting assignment' : tab === 'All Riders' ? 'Branch rider directory' : 'Live rider status'}</span><span aria-live="polite">{resultCount} {tab === 'Ready' ? 'orders' : tab === 'All Riders' ? 'riders' : 'assignments'}</span></div>
    {tab === 'All Riders' ? <div className="crm-rider-directory-head" aria-hidden="true"><span>Rider</span><span>Branch</span><span>Status</span><span>Tasks</span></div> : <div className="crm-assignments-table-head" aria-hidden="true"><span>Order</span><span>Rider</span><span>Schedule</span><span>Status</span><span /></div>}
    <div className={`crm-assignments-list${tab === 'All Riders' ? ' crm-rider-directory-list' : ''}`} aria-label={`${tab} assignments`}>
      {(admin.ordersLoading || !riders.deliveryReady && !riders.deliveryError) ? <CrmSkeleton variant="rows" rows={5} /> : tab === 'All Riders' ? (allRiders.length ? visibleRiders.map(agent => <article className="crm-rider-directory-row" key={`${agent.branchId}:${agent.id}`}>
        <span className="crm-rider-directory-person"><span className="crm-field-icon is-purple"><Icon name="users" size={18} /></span><span><strong>{agent.name}</strong><small>{agent.phone || 'Mobile unavailable'}</small></span></span>
        <span><strong>{agent.branchName || admin.state.branches.find(branch => branch.id === agent.branchId)?.name || 'Branch unavailable'}</strong></span>
        <span className={`crm-rider-status${agent.status === 'Available' ? ' is-completed' : ''}`}>{agent.status}</span>
        <span><strong>{agent.activeTaskCount ?? 0} active</strong><small>{agent.completedTaskCount ?? 0} completed · {agent.taskCount ?? 0} total</small></span>
      </article>) : <div className="crm-assignments-empty"><strong>No riders for these filters.</strong><p>Try another branch, status or search.</p></div>) : visible.length ? visible.map(row => {
        const routeKind = row.tasks.length > 1 ? 'Both' : row.task?.kind === 'Delivery' ? 'Drop' : row.task?.kind ?? (row.order?.status === 'Pending' ? 'Pickup' : 'Drop')
        const response = row.task ? riders.responses[row.task.id] : undefined
        const completedAt = row.task?.status === 'Completed' ? latestCompletion(row) : undefined
        const both = row.tasks.length > 1
        return <article className="crm-assignments-row" key={row.id}>
          <div className={`crm-assignment-summary${tab === 'Completed' ? ' is-completed-tab' : ''}`}>
            <span className="crm-assignments-order"><span className="crm-field-icon is-blue"><Icon name="receipt" size={18} /></span><span><strong>{row.order?.id ?? row.task?.orderId}</strong><small>{row.order?.snapshot.customer ?? 'Customer unavailable'}</small></span></span>
            <span className="crm-assignments-rider"><span className="crm-field-icon is-purple"><Icon name="users" size={18} /></span><span><strong>{row.task ? agents.get(row.task.agentId)?.name ?? 'Rider unavailable' : 'Awaiting rider'}</strong><small>{row.task ? routeKind : `${routeKind} · ${row.order?.snapshot.branch ?? ''}`}</small>{response?.status === 'Rejected' && <small className="crm-rider-reason">{response.replacementId ? 'Reassigned' : `Rejected: ${response.reason}`}</small>}</span></span>
            <span className="crm-assignments-schedule"><span className="crm-field-icon is-amber"><Icon name="calendar" size={18} /></span><span><strong>{row.task ? displayDate(row.task.date) : `Due ${displayDate(row.order!.dueDate)}`}</strong><small>{row.task ? `${riders.routes[row.task.id]?.time ? riders.routes[row.task.id]!.time + ' IST · ' : ''}${row.task.window}` : riders.requestedSlot(row.order!.id) ? `${riders.requestedSlot(row.order!.id)!.date} · ${riders.requestedSlot(row.order!.id)!.time} IST requested` : 'Booking slot not recorded'}</small>{row.task && riders.routes[row.task.id]?.rescheduled && <small>New appointment: {riders.routes[row.task.id]!.rescheduled!.date} · {riders.routes[row.task.id]!.rescheduled!.time} IST</small>}{row.task?.status === 'Completed' && <small>Completed: {assignmentTime(completedAt)}</small>}</span></span>
            {row.task ? both ? <span className="crm-cell-stack crm-both-status"><CrmBadge status="Both" />{row.tasks.map(route => <span className="crm-assignment-route-status" key={route.id}><small>{route.kind === 'Delivery' ? 'Drop' : 'Pickup'}</small><CrmRiderBadge task={route} /><button type="button" className="crm-text-button" onClick={() => setDetailId(route.id)}>View <Icon name="eye" size={16} /></button></span>)}</span> : <span className="crm-completed-single-status"><CrmRiderBadge task={row.task} /></span> : <span className="crm-rider-status">Ready</span>}
            <span className="crm-assignments-expand">{!both && row.task && <button type="button" className="crm-text-button" onClick={() => setDetailId(row.task!.id)}>View <Icon name="eye" size={16} /></button>}</span>
          </div>
          {!row.task && row.order && access.can('delivery', 'manage', row.order.branchId) && <div className="crm-assignments-quick-action">{controls(row)}</div>}
        </article>
      }) : <div className="crm-assignments-empty"><strong>No {tab.toLowerCase()} {tab === 'Ready' ? 'orders' : 'routes'} for these filters.</strong><p>{tab === 'Ready' ? 'Eligible pickups and ready deliveries will appear here.' : 'Try another date period, branch, rider or clear the search and filters.'}</p></div>}
    </div>
    <footer className="crm-assignments-pagination"><span aria-live="polite">{resultCount ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, resultCount)} of ${resultCount}` : '0 results'}</span><label>Per page<select value={pageSize} onChange={event => setPageSize(Number(event.target.value))}>{[5, 10, 20].map(size => <option key={size}>{size}</option>)}</select></label><div><button type="button" disabled={page === 1} aria-label="Previous assignments page" onClick={() => setPageState({ key: pageKey, page: page - 1 })}>‹</button><span>Page {page} of {pageCount}</span><button type="button" disabled={page === pageCount} aria-label="Next assignments page" onClick={() => setPageState({ key: pageKey, page: page + 1 })}>›</button></div></footer>
  </CrmPanel>
    {detail && <Dialog title={`${detail.order?.id ?? detail.id} · Route details`} className="crm-record-popup crm-assignment-view" onClose={() => setDetailId(null)}><CrmAssignmentEssentials order={detail.order} {...(detail.task ? { task: detail.task } : {})}>{controls(detail)}</CrmAssignmentEssentials></Dialog>}
    {assignment && order && <CrmAssignRiderDialog order={order} {...(task ? { task } : {})} onClose={() => setAssignment(null)} onAssigned={() => { setDetailId(null); changeTab('Assigned') }} />}
  </>
}
