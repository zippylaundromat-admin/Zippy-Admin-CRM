import { branchSlots, closureReason, orderWorkflow, saveOrderWorkflow } from '../branch/store'
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { AdminContext, useAdmin, type AdminStore } from '@/features/admin/context/AdminContext'
import type { DeliveryTask, NewOrderInput, OrderEvent } from '@/types/admin'
import type { Operation } from '@/features/operations/utils/commands'
import { dayKey, makeId, shiftDay } from '@/utils/date'
import { useCrmAccess } from '../access/CrmAccessContext'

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
  assignRoute: (action: Extract<Operation, { type: 'assign' | 'reassign' }>, time: string) => { error: string | null; id: string }
}
const RiderContext = createContext<RiderStore | null>(null)
export function useCrmRiders() { const context = useContext(RiderContext); if (!context) throw new Error('CRM rider provider is required'); return context }
export function windowForTime(time: string) { return bookingWindows[time < '12:00' ? 0 : time < '16:00' ? 1 : 2]! }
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
  const admin = useAdmin(), access = useCrmAccess()
  const [workflow, setWorkflow] = useState<Workflow>({ responses: {}, routes: {}, bookings: {} }), ref = useRef(workflow)
  // Deterministic sample rider acknowledgements; CRM never submits a rider response.
  useEffect(() => {
    const waiting = admin.state.deliveries.filter(task => task.status === 'Scheduled' && !workflow.responses[task.id])
    if (!waiting.length) return
    const timer = setTimeout(() => {
      const responses = { ...ref.current.responses }
      for (const task of waiting) responses[task.id] = { agentId: task.agentId, status: 'Accepted', at: new Date().toISOString(), reason: 'Sample rider acknowledgement' }
      const next = { ...ref.current, responses }
      ref.current = next
      setWorkflow(next)
    }, 1600)
    return () => clearTimeout(timer)
  }, [admin.state.deliveries, workflow.responses])
  function save(next: Workflow) { ref.current = next; setWorkflow(next) }
  function statusFor(task: DeliveryTask) { return riderStatus(task, ref.current.responses[task.id], ref.current.routes[task.id]) }
  function permittedTask(id: string) { return admin.state.deliveries.find(row => row.id === id && access.can('delivery', 'manage') && access.canBranch(row.branchId)) }
  function addEvent(id: string, title: string, detail: string, patch: Partial<RouteProgress> = {}) {
    const previous = ref.current.routes[id] ?? { events: [] }
    save({ ...ref.current, routes: { ...ref.current.routes, [id]: { ...previous, ...patch, events: [...previous.events, { id: makeId('CRM-EVENT'), at: new Date().toISOString(), actor: admin.state.profileName, title, detail }] } } })
  }
  function respond(id: string, response: 'Accepted' | 'Rejected', reason = '') {
    const task = permittedTask(id), order = admin.state.orders.find(row => row.id === task?.orderId)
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
    if (!task || task.status !== 'On route' || task.handover || ref.current.routes[id]?.arrivedAt) return 'Start an active route before recording arrival.'
    addEvent(id, 'Arrived', 'Rider arrived at the customer address.', { arrivedAt: new Date().toISOString() })
    admin.notify('Arrival recorded. Customer handover is now available.')
    return null
  }
  function reschedule(id: string, date: string, time: string, reason: string) {
    const task = permittedTask(id)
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
    const kind = admin.state.orders.find(order => order.id === orderId)?.status === 'Pending' ? 'Pickup' : 'Delivery'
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
  function assignRoute(action: Extract<Operation, { type: 'assign' | 'reassign' }>, time: string) {
    const error = slotError(action.date, time, 14); if (error) return { error, id: '' }
    const result = operate({ ...action, window: windowForTime(time) })
    if (!result.error) addEvent(result.id, 'Appointment scheduled', `${action.date} ${time} IST`, { time })
    return result
  }
  return <RiderContext.Provider value={{ ...workflow, statusFor, respond, arrive, reschedule, requestedSlot, changeBooking, createOrder, assignRoute }}><AdminContext.Provider value={{ ...admin, operate, advanceOrder: id => { const result = operate({ type: 'advance', id }); if (result.error) admin.notify(result.error) } }}>{children}</AdminContext.Provider></RiderContext.Provider>
}
