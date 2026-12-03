import { useId, useState, type FormEvent } from 'react'
import type { AdminOrder, DeliveryTask } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useManagement } from '@/features/management/context/ManagementContext'
import { dayKey, shiftDay, makeId } from '@/utils/date'
import { Dialog } from '../components/CrmDialog'
import { useCrmAccess } from '../access/CrmAccessContext'
import { approvedLeave, loadStaffState, sharedStaffState, useStaffRevision } from '../staff/pages/staffData'
import { closureReason, nextWorkingDate } from '../branch/store'
import { useCrmRiders, windowForTime } from './CrmRiderProvider'
import '../branch/branch-workflows.css'

export function CrmAssignRiderDialog({ order, task, onClose, onAssigned }: { order: AdminOrder; task?: DeliveryTask; onClose: () => void; onAssigned?: () => void }) {
  useStaffRevision()
  const admin = useAdmin(), management = useManagement(), access = useCrmAccess(), riders = useCrmRiders(), requested = riders.requestedSlot(order.id)
  const [date, setDate] = useState(task?.date && task.date >= dayKey() ? task.date : requested?.date && requested.date >= dayKey() ? requested.date : nextWorkingDate()), [time, setTime] = useState(task ? riders.routes[task.id]?.time ?? '09:00' : requested?.time ?? '09:00')
  const [kind, setKind] = useState<DeliveryTask['kind']>(task?.kind ?? (order.status === 'Pending' ? 'Pickup' : 'Delivery'))
  const routeHelpId = useId()
  const routeError = kind === 'Pickup'
    ? order.status !== 'Pending' ? 'Pickup can be assigned while the order is pending.' : ''
    : !['Ready', 'Out for delivery'].includes(order.status) ? 'Drop can be assigned once the order is ready for delivery.' : ''
  const [riderId, setRiderId] = useState(task?.agentId ?? ''), [notes, setNotes] = useState(task?.notes ?? ''), [error, setError] = useState('')
  const people = admin.state.agents.filter(agent => access.canBranch(agent.branchId)).map(agent => ({ id: agent.id, name: agent.name, phone: agent.phone, email: '', branchId: agent.branchId, role: 'Rider', isRider: true, active: true, offDuty: agent.status === 'Off duty', capacity: agent.capacity }))
  const staff = sharedStaffState() ?? loadStaffState(people, management.state.attendance, management.state.leaves)
  const closed = closureReason(date)
  const options = admin.state.agents.filter(agent => agent.branchId === order.branchId).map(agent => {
    const leave = approvedLeave(staff.leaves, agent.id, date), active = admin.state.deliveries.filter(route => route.agentId === agent.id && route.date === date && route.id !== task?.id && ['Scheduled', 'On route'].includes(route.status)).length
    const reason = leave ? `Approved leave until ${leave.to}` : agent.status === 'Off duty' ? 'Off duty' : closed ? closed : time < '09:00' || time >= '19:00' ? 'Outside 09:00–19:00 shift' : active >= agent.capacity ? 'At capacity' : ''
    return { ...agent, active, reason }
  })
  const selected = options.find(agent => agent.id === riderId), canAssign = access.can('delivery', 'manage') && access.canBranch(order.branchId)
  function submit(event: FormEvent) {
    event.preventDefault()
    if (routeError) { setError(routeError); return }
    if (!canAssign || !selected || selected.reason) { setError(selected?.reason || 'Choose an available branch rider.'); return }
    const result = task?.status === 'Scheduled'
      ? riders.assignRoute({ type: 'reassign', id: task.id, agentId: selected.id, date, window: windowForTime(time), notes }, time)
      : riders.assignRoute({ type: 'assign', id: makeId('CRM-ROUTE'), orderId: order.id, kind, agentId: selected.id, date, window: windowForTime(time), notes }, time)
    if (result.error) setError(result.error); else { onAssigned?.(); onClose() }
  }
  return <Dialog title={task ? 'Reassign rider' : 'Assign rider'} className="crm-branch-popup" onClose={onClose}><form className="crm-form" onSubmit={submit}><p className="crm-branch-note">{order.id} · {order.snapshot.customer}</p>
    <label>Assignment type<select required value={kind} disabled={!!task} aria-describedby={routeError ? routeHelpId : undefined} onChange={event => { setKind(event.target.value as DeliveryTask['kind']); setError('') }}><option value="Pickup">Pickup</option><option value="Delivery">Drop (delivery)</option></select></label>
    {routeError && <p id={routeHelpId} className="crm-branch-notice" role="status">{routeError}</p>}
    <div className="crm-branch-grid"><label>Route date<input type="date" required min={dayKey()} max={shiftDay(dayKey(), 14)} value={date} onChange={event => { setDate(event.target.value); setError('') }} /></label><label>Time · IST<input type="time" required min="09:00" max="18:59" value={time} onChange={event => { setTime(event.target.value); setError('') }} /></label></div>
    <label>Branch rider<select required value={riderId} onChange={event => { setRiderId(event.target.value); setError('') }}><option value="">Choose rider</option>{options.map(agent => <option key={agent.id} value={agent.id} disabled={!!agent.reason}>{agent.name} · {agent.reason || `${agent.active}/${agent.capacity} routes`}</option>)}</select></label>
    {options.some(agent => agent.reason) && <details><summary>Unavailable riders</summary><ul className="crm-branch-audit">{options.filter(agent => agent.reason).map(agent => <li key={agent.id}>{agent.name}<small>{agent.reason}</small></li>)}</ul></details>}{selected?.reason && <p className="crm-branch-notice">{selected.reason}</p>}{closed && <p className="crm-branch-notice">{closed}</p>}<label>Instructions<textarea maxLength={500} value={notes} onChange={event => setNotes(event.target.value)} /></label>{error && <p className="crm-error" role="alert">{error}</p>}<div className="crm-dialog-actions"><button type="button" className="crm-button crm-button-light" onClick={onClose}>Cancel</button><button type="submit" className="crm-button" disabled={!canAssign || !!routeError || !selected || !!selected.reason}>{task ? 'Save assignment' : 'Assign rider'}</button></div>
  </form></Dialog>
}
