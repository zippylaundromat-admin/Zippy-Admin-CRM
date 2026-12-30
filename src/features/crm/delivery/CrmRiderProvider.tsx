import { branchSlots, closureReason, orderWorkflow, saveOrderWorkflow } from '../branch/store'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { AdminContext, useAdmin, type AdminStore } from '@/features/admin/context/AdminContext'
import type { AdminOrder, DeliveryTask, NewOrderInput, OrderEvent } from '@/types/admin'
import type { Operation } from '@/features/operations/utils/commands'
import { dayKey, makeId, shiftDay } from '@/utils/date'
import { useCrmAccess } from '../access/CrmAccessContext'
import { getSupabaseClient } from '@/lib/supabase/client'
import { assignCrmRider, readCrmDelivery, windowForTime, type CrmRoute } from './crmDeliveryRepository'
export { windowForTime } from './crmDeliveryRepository'
export type DeliveryAssignmentMode = 'Pickup' | 'Drop' | 'Both'

export const bookingWindows: DeliveryTask['window'][] = ['Morning · 9 AM–12 PM', 'Afternoon · 12–4 PM', 'Evening · 4–8 PM']
export interface BookingSlot { date: string; time: string; window: DeliveryTask['window'] }
export interface RiderResponse { agentId: string; status: 'Accepted' | 'Rejected'; at: string; reason: string; replacementId?: string }
export interface RouteProgress {
  arrivedAt?: string
  time?: string
  events: OrderEvent[]
  rescheduled?: { date: string; time: string; reason: string; at: string; replacementId?: string }
}
interface Workflow { responses: Record<string, RiderResponse>; routes: Record<string, RouteProgress>; bookings: Record<string, BookingSlot> }
interface RiderStore extends Workflow {
  statusFor: (task: DeliveryTask) => string
  respond: (id: string, response: 'Accepted' | 'Rejected', reason?: string) => string | null
  arrive: (id: string) => string | null
  reschedule: (id: string, date: string, time: string, reason: string) => string | null
  requestedSlot: (orderId: string) => BookingSlot | undefined
  changeBooking: (orderId: string, date: string, time: string, reason: string) => string | null
  createOrder: (id: string, input: NewOrderInput, booking: BookingSlot | undefined) => { error: string | null; id: string }
  assignRoute: (input: { order: AdminOrder; task?: DeliveryTask; mode: DeliveryAssignmentMode; agentId: string; date: string; time: string; notes: string; requestId: string }) => Promise<void>
  deliveryError: string
  deliveryReady: boolean
  refreshAssignment: (orderId?: string) => Promise<void>
}
const RiderContext = createContext<RiderStore | null>(null)
export function useCrmRiders() { const context = useContext(RiderContext); if (!context) throw new Error('CRM rider provider is required'); return context }
export function riderStatus(task: DeliveryTask, response?: RiderResponse, route?: RouteProgress) {
  if (task.status === 'Completed') return 'Completed'
  if (task.status === 'On route') return route?.arrivedAt && !task.handover ? 'Arrived' : 'In Progress'
  if (task.status === 'Scheduled') return response?.agentId === task.agentId && response.status === 'Accepted' ? 'Accepted' : 'Pending'
  if (route?.rescheduled) return 'Rescheduled'
  return response?.status === 'Rejected' ? 'Rejected' : task.status
}
function slotError(date: string, time: string, days: number) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time) || time < '09:00' || time >= '20:00') return 'Choose a valid appointment between 09:00 and 19:59 IST.'
  const appointment = new Date(`${date}T${time}:00+05:30`)
  if (!Number.isFinite(appointment.getTime()) || dayKey(appointment) !== date || date > shiftDay(dayKey(), days) || appointment.getTime() <= Date.now()) return `Choose a future appointment within ${days} days.`
  return null
}
export function CrmRiderProvider({ children }: { children: ReactNode }) {
  const source = useAdmin(), access = useCrmAccess()
  const orderSnapshot = source.state.orders
  const orderIdentity = JSON.stringify(orderSnapshot.map(order => [order.id, order.backendId, order.branchId]).sort())
  const scope = JSON.stringify([access.profile, source.state.branches.filter(branch =>
    access.can('delivery', 'view', branch.id)).map(branch => branch.id).sort()])
  const latestOrders = useRef(orderSnapshot)
  latestOrders.current = orderSnapshot
  const knownOrderIds = new Set(orderSnapshot.map(order => order.id))
  const [remote, setRemote] = useState<{ scope: string; result: Awaited<ReturnType<typeof readCrmDelivery>> }>()
  const [deliveryError, setDeliveryError] = useState('')
  const [revision, setRevision] = useState(0)
  const refreshOrders = source.refreshOrders
  const live = remote?.scope === scope ? remote.result : null
  const scopedRoutes = live?.routes.filter(task => knownOrderIds.has(task.orderId) && access.can('delivery', 'view', task.branchId)) ?? []
  const scopedRiders = live?.riders.filter(rider => access.can('delivery', 'view', rider.branchId)) ?? []
  const admin: AdminStore = { ...source, state: { ...source.state, agents: scopedRiders, deliveries: scopedRoutes } }
  const [workflow, setWorkflow] = useState<Workflow>({ responses: {}, routes: {}, bookings: {} }), ref = useRef(workflow)
  useEffect(() => {
    const client = getSupabaseClient()
    let timer: number | undefined
    let reading = false
    let active = true
    let subscribed = false
    let resync = false
    const orderIds = new Set<string>()
    const refresh = () => {
      if (!active) return
      window.clearTimeout(timer)
      timer = window.setTimeout(async () => {
        if (!active || reading) return
        const ids = [...orderIds]
        const all = resync
        orderIds.clear()
        resync = false
        if (!all && !ids.length) return
        reading = true
        try {
          await refreshOrders(all ? { silent: true } : { silent: true, orderIds: ids })
          if (active) setRevision(value => value + 1)
        } finally {
          reading = false
          if (active && (resync || orderIds.size)) refresh()
        }
      }, 120)
    }
    const channel = client.channel(`crm-assignment-updates:${access.profile}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_order_live_updates' }, payload => {
        if ('order_id' in payload.new && typeof payload.new.order_id === 'string') {
          orderIds.add(payload.new.order_id)
          refresh()
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'staff_terms' }, () => {
        resync = true
        refresh()
      })
      .subscribe(status => {
        subscribed = status === 'SUBSCRIBED'
        if (subscribed) { resync = true; refresh() }
      })
    const fallback = window.setInterval(() => {
      if (!subscribed && document.visibilityState === 'visible') {
        resync = true
        refresh()
      }
    }, 30000)
    return () => {
      active = false
      window.clearTimeout(timer)
      window.clearInterval(fallback)
      void client.removeChannel(channel)
    }
  }, [access.profile, refreshOrders])
  useEffect(() => {
    let current = true
    void readCrmDelivery(latestOrders.current).then(result => {
      if (!current) return
      setRemote(previous => {
        if (previous?.scope !== scope) return { scope, result }
        const reconcile = <T extends { id: string; branchId: string }>(before: T[], after: T[]) => {
          const previousRows = new Map(before.map(row => [`${row.branchId}:${row.id}`, row]))
          const rows = after.map(row => {
            const old = previousRows.get(`${row.branchId}:${row.id}`)
            return old && JSON.stringify(old) === JSON.stringify(row) ? old : row
          })
          return rows.length === before.length && rows.every((row, index) => row === before[index]) ? before : rows
        }
        const routes = reconcile(previous.result.routes, result.routes)
        const riders = reconcile(previous.result.riders, result.riders)
        return routes === previous.result.routes && riders === previous.result.riders
          ? previous : { scope, result: { routes, riders } }
      })
      setDeliveryError('')
    }).catch(() => {
      if (!current) return
      setDeliveryError('Unable to load branch rider assignments from Supabase.')
    })
    return () => { current = false }
  }, [scope, orderIdentity, revision])
  const routeDetails = Object.fromEntries(scopedRoutes.map(task => [task.id, {
    events: task.history, time: task.time, ...(task.arrivedAt ? { arrivedAt: task.arrivedAt } : {}),
  } satisfies RouteProgress]))
  const routeResponses = Object.fromEntries(scopedRoutes.flatMap(task => {
    const status = task.remoteStatus
    if (!task.responseAt || !['accepted', 'rejected', 'on_the_way', 'arrived', 'customer_handover', 'completed', 'branch_received'].includes(status)) return []
    return [[task.id, { agentId: task.agentId, status: status === 'rejected' ? 'Rejected' : 'Accepted', at: task.responseAt, reason: task.responseReason } satisfies RiderResponse] as const]
  }))
  function save(next: Workflow) { ref.current = next; setWorkflow(next) }
  async function refreshAssignment(orderId?: string) {
    await refreshOrders(orderId ? { silent: true, orderIds: [orderId] } : { silent: true })
    setRevision(value => value + 1)
  }
  function statusFor(task: DeliveryTask) {
    const remoteStatus = (task as CrmRoute).remoteStatus
    if (remoteStatus === 'pending') return task.kind === 'Delivery' && !(task as CrmRoute).bookingSlotId ? 'Awaiting Ready' : 'Pending'
    if (remoteStatus === 'accepted') return 'Accepted'
    if (remoteStatus === 'on_the_way') return 'In Progress'
    if (remoteStatus === 'arrived') return 'Arrived'
    if (remoteStatus === 'customer_handover') return task.kind === 'Pickup' ? 'Awaiting branch receipt' : 'Customer handover'
    if (remoteStatus === 'branch_received' || remoteStatus === 'completed') return 'Completed'
    if (remoteStatus === 'rescheduled') return 'Rescheduled'
    if (remoteStatus === 'rejected') return 'Rejected'
    if (remoteStatus === 'failed') return 'Failed'
    if (remoteStatus === 'cancelled') return 'Cancelled'
    return riderStatus(task, routeResponses[task.id], routeDetails[task.id])
  }
  function permittedTask(id: string) { return admin.state.deliveries.find(row => row.id === id && access.can('delivery', 'manage') && access.canBranch(row.branchId)) }
  function addEvent(id: string, title: string, detail: string, patch: Partial<RouteProgress> = {}) {
    const previous = ref.current.routes[id] ?? { events: [] }
    save({ ...ref.current, routes: { ...ref.current.routes, [id]: { ...previous, ...patch, events: [...previous.events, { id: makeId('CRM-EVENT'), at: new Date().toISOString(), actor: admin.state.profileName, title, detail }] } } })
  }
  function respond(id: string, response: 'Accepted' | 'Rejected', reason = '') {
    const task = permittedTask(id), order = admin.state.orders.find(row => row.id === task?.orderId)
    if (task?.backendId) return 'Assignments can only receive a response from their assigned rider.'
    if (!task || !order || order.status === 'Cancelled' || task.handover || statusFor(task) !== 'Pending') return 'Only pending assignments in your branch can receive a response.'
    if (response === 'Rejected' && (reason.trim().length < 3 || reason.trim().length > 300)) return 'Enter a rejection reason of 3–300 characters.'
    if (response === 'Rejected') { const result = admin.operate({ type: 'deliveryAction', id, action: 'cancel', reason: `Rider rejected: ${reason.trim()}`, allowDue: false }); if (result.error) return result.error }
    save({ ...ref.current, responses: { ...ref.current.responses, [id]: { agentId: task.agentId, status: response, at: new Date().toISOString(), reason: reason.trim() } } })
    addEvent(id, `Rider ${response.toLowerCase()}`, reason.trim() || 'Rider accepted this route.')
    admin.notify(response === 'Accepted' ? 'Rider accepted. Start the route at its scheduled time.' : 'Rider rejected. Reassign the order to another rider.')
    return null
  }
  function arrive(id: string) {
    const task = permittedTask(id)
    if (task?.backendId) return 'Arrival must be recorded by the assigned rider workflow.'
    if (!task || task.status !== 'On route' || task.handover || ref.current.routes[id]?.arrivedAt) return 'Start an active route before recording arrival.'
    addEvent(id, 'Arrived', 'Rider arrived at the customer address.', { arrivedAt: new Date().toISOString() })
    admin.notify('Arrival recorded. Customer handover is now available.')
    return null
  }
  function reschedule(id: string, date: string, time: string, reason: string) {
    const task = permittedTask(id)
    if (task?.backendId) return 'Use the protected delivery workflow to reschedule this route.'
    if (!task || !['Scheduled', 'On route'].includes(task.status) || task.handover) return 'Only active routes without a confirmed handover can be rescheduled.'
    if (reason.trim().length < 3 || reason.trim().length > 300) return 'Enter a reschedule reason of 3–300 characters.'
    const error = slotError(date, time, 14); if (error) return error
    const result = admin.operate({ type: 'deliveryAction', id, action: 'cancel', reason: `Rescheduled to ${date} ${time} IST: ${reason.trim()}`, allowDue: false })
    if (result.error) return result.error
    addEvent(id, 'Rescheduled', `${date} ${time} IST · ${reason.trim()}`, { rescheduled: { date, time, reason: reason.trim(), at: new Date().toISOString() } })
    admin.notify('Rescheduled appointment saved. Assign a rider from the Ready tab.')
    return null
  }
  function requestedSlot(orderId: string) {
    const order = admin.state.orders.find(row => row.id === orderId)
    const kind = order?.status === 'Pending' ? 'Pickup' : 'Delivery'
    const routes = live?.routes.filter(task => task.orderId === orderId && task.kind === kind && ['Scheduled', 'On route'].includes(task.status))
    const booked = routes?.find(task => !task.agentId) ?? routes?.[0]
    if (booked) return { date: booked.date, time: booked.time, window: booked.window }
    const task = admin.state.deliveries.find(task => task.orderId === orderId && task.kind === kind && ref.current.routes[task.id]?.rescheduled && !ref.current.routes[task.id]?.rescheduled?.replacementId)
    const rescheduled = task ? ref.current.routes[task.id]?.rescheduled : undefined
    return rescheduled ? { date: rescheduled.date, time: rescheduled.time, window: windowForTime(rescheduled.time) } : kind === 'Pickup' ? ref.current.bookings[orderId] : undefined
  }
  const operate: AdminStore['operate'] = action => {
    if (action.type === 'advance') {
      const order = admin.state.orders.find(row => row.id === action.id)
      if (order?.mode === 'Pickup & delivery' && ['Pending', 'Ready', 'Out for delivery'].includes(order.status)) return { error: 'Use a rider assignment and its confirmed handover to advance this doorstep order.', id: '' }
    }
    if (action.type === 'deliveryAction' || action.type === 'crmCustomerHandover' || action.type === 'customerHandover') {
      const task = admin.state.deliveries.find(row => row.id === action.id)
      if (task?.backendId) return { error: 'This route must be updated through its Supabase fulfillment workflow.', id: task.id }
      if (task && action.type === 'deliveryAction' && action.action === 'start') {
        if (statusFor(task) !== 'Accepted') return { error: 'Awaiting the rider acknowledgement before the route can start.', id: '' }
        const time = ref.current.routes[task.id]?.time
        if (time && new Date(`${task.date}T${time}:00+05:30`).getTime() > Date.now()) return { error: 'The route cannot start before its scheduled appointment.', id: '' }
      }
      if (task && (action.type === 'crmCustomerHandover' || action.type === 'customerHandover') && !ref.current.routes[task.id]?.arrivedAt) return { error: 'Mark the rider as Arrived before confirming customer handover.', id: '' }
    }
    const result = admin.operate(action)
    if (!result.error && action.type === 'reassign') {
      const responses = { ...ref.current.responses }; delete responses[action.id]
      const old = ref.current.routes[action.id] ?? { events: [] }
      const route: RouteProgress = { events: old.events, ...(old.time ? { time: old.time } : {}) }
      save({ ...ref.current, responses, routes: { ...ref.current.routes, [action.id]: route } })
      addEvent(action.id, 'Reassigned', `Rider ${action.agentId} · ${action.date} · ${action.window}. Awaiting acceptance.`)
    }
    if (!result.error && action.type === 'assign') {
      const previous = admin.state.deliveries.find(task => task.orderId === action.orderId && task.kind === action.kind && ((ref.current.responses[task.id]?.status === 'Rejected' && !ref.current.responses[task.id]?.replacementId) || (ref.current.routes[task.id]?.rescheduled && !ref.current.routes[task.id]?.rescheduled?.replacementId)))
      if (previous) {
        const response = ref.current.responses[previous.id], rescheduled = ref.current.routes[previous.id]?.rescheduled
        if (response?.status === 'Rejected') save({ ...ref.current, responses: { ...ref.current.responses, [previous.id]: { ...response, replacementId: result.id } } })
        if (rescheduled) addEvent(previous.id, 'Replacement assigned', result.id, { rescheduled: { ...rescheduled, replacementId: result.id } })
      }
    }
    return result
  }
  function bookingError(branchId: string, orderId: string, date: string, time: string) {
    const closed = closureReason(date)
    if (closed) return closed
    const slot = branchSlots.find(slot => time >= slot.id && time < slot.end)
    if (!slot) return 'Choose a booking between 09:00 and 18:59 IST.'
    const used = Object.entries(ref.current.bookings).filter(([id, booking]) => id !== orderId && booking.date === date && booking.time >= slot.id && booking.time < slot.end && admin.state.orders.some(order => order.id === id && order.branchId === branchId && order.status !== 'Cancelled')).length
    return used >= slot.capacity ? 'This booking slot is full. Choose another time.' : null
  }
  function changeBooking(orderId: string, date: string, time: string, reason: string) {
    const order = admin.state.orders.find(order => order.id === orderId)
    if (!order || order.status !== 'Pending' || !access.can('orders', 'manage') || !access.canBranch(order.branchId)) return 'Only pending orders in your branch can be rescheduled.'
    if (admin.state.deliveries.some(route => route.orderId === orderId && route.kind === 'Pickup' && route.handover)) return 'Pickup handover is already recorded.'
    const error = slotError(date, time, 30) ?? bookingError(order.branchId, orderId, date, time)
    if (error) return error
    if (reason.trim().length < 5 || reason.trim().length > 300) return 'Enter a reason of 5–300 characters.'
    const current = orderWorkflow(order)
    if (`${date}T${time}` > current.promise) return 'The booking must precede the branch delivery promise. Update the promise first.'
    save({ ...ref.current, bookings: { ...ref.current.bookings, [orderId]: { date, time, window: windowForTime(time) } } })
    saveOrderWorkflow(orderId, { ...current, booking: { date, time }, history: [...current.history, { at: new Date().toISOString(), actor: admin.state.profileName, detail: `Booking changed to ${date} ${time} IST · ${reason.trim()}` }] })
    admin.notify('Customer booking changed. Existing rider assignments remain unchanged.')
    return null
  }
  function createOrder(id: string, input: NewOrderInput, booking: BookingSlot | undefined) {
    if (!booking) return input.mode === 'Branch drop-off' ? operate({ type: 'createOrder', id, input }) : { error: 'Choose a customer pickup appointment.', id: '' }
    const error = slotError(booking.date, booking.time, 30) ?? bookingError(input.branchId, id, booking.date, booking.time)
    if (error) return { error, id: '' }
    if (booking.date > input.dueDate) return { error: 'The customer appointment must be on or before the order due date.', id: '' }
    const result = operate({ type: 'createOrder', id, input })
    if (!result.error) save({ ...ref.current, bookings: { ...ref.current.bookings, [result.id]: { ...booking } } })
    return result
  }
  async function assignRoute(input: Parameters<RiderStore['assignRoute']>[0]) {
    const { order, task, mode, agentId, date, time, notes, requestId } = input
    const kind: DeliveryTask['kind'] = mode === 'Pickup' ? 'Pickup' : 'Delivery'
    const appointment = new Date(`${date}T${time}:00+05:30`)
    if (!Number.isFinite(appointment.getTime()) || dayKey(appointment) !== date || appointment.getTime() <= Date.now()) {
      throw new Error('Choose a future branch appointment.')
    }
    if (!access.can('delivery','manage',order.branchId) || !access.canBranch(order.branchId) ||
      !live || !live.riders.some(rider => rider.id === agentId && rider.branchId === order.branchId && rider.status === 'Available')) {
      throw new Error('Choose an available rider assigned to this branch.')
    }
    if (mode === 'Both' && task) throw new Error('Refresh this assignment before choosing Both.')
    if (mode === 'Both' && live.routes.some(route => route.orderId === order.id && route.agentId && !['Cancelled', 'Failed'].includes(route.status))) {
      throw new Error('This order already has a pickup or drop assignment.')
    }
    const current = live.routes.find(route => task?.status === 'Scheduled' ? route.id === task.id
      : route.orderId === order.id && route.kind === kind && route.remoteStatus === 'pending' && !route.agentId)
    if (task?.status === 'Scheduled' && !current) throw new Error('Refresh this assignment and try again.')
    await assignCrmRider({ order, mode, staffId: agentId, date, time, notes, requestId, ...(current ? { task: current } : {}) })
    setRevision(value => value + 1)
    admin.notify('Rider assignment saved.')
  }
  return <RiderContext.Provider value={{ ...workflow, routes: { ...workflow.routes, ...routeDetails }, responses: { ...workflow.responses, ...routeResponses }, deliveryError, deliveryReady: live !== null, refreshAssignment, statusFor, respond, arrive, reschedule, requestedSlot, changeBooking, createOrder, assignRoute }}><AdminContext.Provider value={{ ...admin, operate, advanceOrder: id => { const result = operate({ type: 'advance', id }); if (result.error) admin.notify(result.error) } }}>{children}</AdminContext.Provider></RiderContext.Provider>
}
