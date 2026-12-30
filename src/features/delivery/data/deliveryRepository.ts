import { getSupabaseClient } from '@/lib/supabase/client'
import type {
  AdminOrder,
  DeliveryAgent,
  DeliveryTask,
  OrderEvent,
} from '@/types/admin'
import { dayKey } from '@/utils/date'

type Json = Record<string, unknown>
const object = (value: unknown): Json =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Json)
    : {}
const string = (value: unknown) => (typeof value === 'string' ? value : '')
const number = (value: unknown) =>
  Number.isFinite(Number(value)) ? Number(value) : 0
const rows = (value: unknown): Json[] =>
  Array.isArray(value) ? value.map(object) : []

const status = (value: unknown): DeliveryTask['status'] => {
  switch (string(value).toLowerCase()) {
    case 'on_the_way':
    case 'arrived':
    case 'customer_handover':
      return 'On route'
    case 'completed':
    case 'branch_received':
      return 'Completed'
    case 'failed':
    case 'rejected':
      return 'Failed'
    case 'cancelled':
      return 'Cancelled'
    default:
      return 'Scheduled'
  }
}

const routeWindow = (value: unknown): DeliveryTask['window'] => {
  const at = new Date(string(value))
  if (Number.isNaN(at.getTime())) return 'Morning · 9 AM–12 PM'
  const hour = Number(
    new Intl.DateTimeFormat('en-IN', {
      hour: '2-digit',
      hour12: false,
      timeZone: 'Asia/Kolkata',
    }).format(at),
  )
  if (hour < 12) return 'Morning · 9 AM–12 PM'
  if (hour < 16) return 'Afternoon · 12–4 PM'
  return 'Evening · 4–8 PM'
}

const eventTitle = (value: unknown) =>
  string(value).replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase())

const eventFromRow = (row: Json): OrderEvent => {
  const details = object(row['details'])
  return {
    id: string(row['id']),
    at: string(row['occurred_at']) || string(row['created_at']),
    title: eventTitle(row['event_type']) || 'Delivery update',
    detail:
      string(details['reason']) ||
      string(details['new_status']) ||
      eventTitle(row['event_type']) ||
      'Delivery assignment updated in Supabase.',
    actor: string(row['actor_id']) || 'Supabase',
  }
}

const readPages = async (
  table: 'order_fulfillments' | 'order_events' | 'staff_terms',
  select: string,
  configure: (query: any) => any,
) => {
  const client = getSupabaseClient()
  const result: Json[] = []
  for (let offset = 0; ; offset += 1000) {
    let query = client
      .from(table)
      .select(select)
      .order('created_at', { ascending: false })
      .range(offset, offset + 999)
    query = configure(query)
    const { data, error } = await query
    if (error) throw error
    const page = rows(data)
    result.push(...page)
    if (page.length < 1000) return result
  }
}

export async function readDeliveryWorkspace(orders: AdminOrder[]): Promise<{
  deliveries: DeliveryTask[]
  agents: DeliveryAgent[]
}> {
  const client = getSupabaseClient()
  const { data: auth, error: authError } = await client.auth.getSession()
  if (authError) throw authError
  if (!auth.session) return { deliveries: [], agents: [] }

  const [fulfillmentRows, termRows] = await Promise.all([
    readPages(
      'order_fulfillments',
      'id,created_at,order_id,branch_id,type,attempt_number,booking_slot_id,scheduled_start,scheduled_end,assigned_staff_id,assignment_version,status,rider_response_status,responded_at,response_reason,arrived_at,accepted_at,customer_handover_at,branch_received_at,completed_at,outcome_reason,confirmed_bag_count,confirmed_garment_count,confirmation_snapshot,version,replaces_fulfillment_id',
      (query) => query.in('type', ['pickup', 'delivery']),
    ),
    readPages(
      'staff_terms',
      'id,created_at,updated_at,staff_id,branch_id,employee_code,joined_on,employment_status,rider_capacity,rider_availability,effective_from,effective_until',
      (query) => query.eq('employment_status', 'active'),
    ).catch((error: unknown) => {
      if (object(error)['code'] === '42501') return []
      throw error
    }),
  ])

  const fulfillmentIds = fulfillmentRows.map((row) => string(row['id'])).filter(Boolean)
  const eventRows: Json[] = []
  for (let start = 0; start < fulfillmentIds.length; start += 100) {
    const chunk = fulfillmentIds.slice(start, start + 100)
    const { data, error } = await client
      .from('order_events')
      .select('id,created_at,order_id,fulfillment_id,event_type,actor_id,occurred_at,details')
      .in('fulfillment_id', chunk)
      .order('occurred_at', { ascending: true })
    if (error) throw error
    eventRows.push(...rows(data))
  }

  const staffIds = [...new Set(termRows.map((row) => string(row['staff_id'])).filter(Boolean))]
  const profileRows: Json[] = []
  for (let start = 0; start < staffIds.length; start += 100) {
    const chunk = staffIds.slice(start, start + 100)
    const { data, error } = await client
      .from('profiles')
      .select('id,full_name,phone_e164')
      .in('id', chunk)
    if (error) throw error
    profileRows.push(...rows(data))
  }

  const profiles = new Map(profileRows.map((row) => [string(row['id']), row]))
  const events = new Map<string, OrderEvent[]>()
  for (const row of eventRows) {
    const id = string(row['fulfillment_id'])
    if (!id) continue
    const current = events.get(id) ?? []
    current.push(eventFromRow(row))
    events.set(id, current)
  }
  const orderByBackendId = new Map(
    orders.filter((order) => order.backendId).map((order) => [order.backendId!, order]),
  )
  const deliveries = fulfillmentRows.map((row): DeliveryTask | null => {
    const backendOrderId = string(row['order_id'])
    const order = orderByBackendId.get(backendOrderId)
    if (!order) return null
    const fulfillmentId = string(row['id'])
    const snapshot = object(row['confirmation_snapshot'])
    const observedCounts = object(snapshot['observed_counts'])
    const history = events.get(fulfillmentId) ?? []
    if (!history.length) {
      history.push({
        id: `${fulfillmentId}-created`,
        at: string(row['created_at']),
        title: 'Fulfillment created',
        detail: 'Delivery task recorded in Supabase.',
        actor: 'Supabase',
      })
    }
    const handoverAt = string(row['customer_handover_at'])
    const task: DeliveryTask = {
      id: fulfillmentId,
      backendId: fulfillmentId,
      backendOrderId,
      orderId: order.id,
      branchId: string(row['branch_id']),
      agentId: string(row['assigned_staff_id']),
      kind: string(row['type']) === 'pickup' ? 'Pickup' : 'Delivery',
      date: dayKey(new Date(string(row['scheduled_start']))),
      window: routeWindow(row['scheduled_start']),
      status: status(row['status']),
      notes: string(row['outcome_reason']) || string(row['response_reason']),
      version: number(row['version']),
      assignmentVersion: number(row['assignment_version']),
      bookingSlotId: string(row['booking_slot_id']),
      history,
    }
    if (handoverAt) {
      task.handover = {
        verifiedAt: handoverAt,
        actor: string(snapshot['confirmed_by']) || string(row['assigned_staff_id']) || 'Supabase',
        bags: number(observedCounts['bags'] ?? row['confirmed_bag_count']) || order.bagCount || 0,
        garments: number(observedCounts['garments'] ?? row['confirmed_garment_count']),
        photo: string(snapshot['evidence_attachment_id']) || 'Camera evidence',
        notes: string(observedCounts['notes']) || 'Customer handover confirmed by the Supabase workflow.',
      }
    }
    const branchReceivedAt = string(row['branch_received_at'])
    if (branchReceivedAt) task.branchReceivedAt = branchReceivedAt
    return task
  }).filter((row): row is DeliveryTask => row !== null)
  const agents = termRows.map((row): DeliveryAgent => {
    const staffId = string(row['staff_id'])
    const profile = profiles.get(staffId) ?? {}
    return {
      id: staffId,
      name: string(profile['full_name']) || staffId,
      phone: string(profile['phone_e164']),
      branchId: string(row['branch_id']),
      capacity: number(row['rider_capacity']),
      status: string(row['rider_availability']) === 'available' ? 'Available' : 'Off duty',
    }
  })

  const { data: current, error: currentError } = await client.auth.getSession()
  if (currentError || current.session?.user.id !== auth.session.user.id) {
    throw new Error('Delivery workspace session changed. Refresh the delivery board.')
  }
  return { deliveries, agents }
}

export function deliveryOrderId(task: DeliveryTask) {
  return task.backendOrderId || task.orderId
}

const slotRange = (date: string, window: DeliveryTask['window']) => {
  const next = new Date(`${date}T00:00:00+05:30`)
  next.setUTCDate(next.getUTCDate() + 1)
  const start = new Date(`${date}T00:00:00+05:30`)
  const hours = window.startsWith('Morning')
    ? [9, 12]
    : window.startsWith('Afternoon')
      ? [12, 16]
      : [16, 20]
  start.setUTCHours(start.getUTCHours() + hours[0]!)
  const end = new Date(`${date}T00:00:00+05:30`)
  end.setUTCHours(end.getUTCHours() + hours[1]!)
  return { dayStart: new Date(`${date}T00:00:00+05:30`).toISOString(), dayEnd: next.toISOString(), windowStart: start.toISOString(), windowEnd: end.toISOString() }
}

async function bookingSlotId(
  branchId: string,
  kind: DeliveryTask['kind'],
  date: string,
  window: DeliveryTask['window'],
) {
  const range = slotRange(date, window)
  const { data, error } = await getSupabaseClient()
    .from('branch_booking_slots')
    .select('id,starts_at,ends_at,is_active,cutoff_at')
    .eq('branch_id', branchId)
    .eq('fulfillment_type', kind === 'Pickup' ? 'pickup' : 'delivery')
    .eq('is_active', true)
    .gte('starts_at', range.dayStart)
    .lt('starts_at', range.dayEnd)
    .gte('starts_at', range.windowStart)
    .lt('starts_at', range.windowEnd)
    .order('starts_at', { ascending: true })
  if (error) throw error
  const slot = rows(data)[0]
  if (!slot) throw new Error('No active Supabase booking slot is available for this route.')
  return string(slot['id'])
}

export async function assignDeliveryTask(input: {
  orderId: string
  branchId: string
  kind: DeliveryTask['kind']
  agentId: string
  date: string
  window: DeliveryTask['window']
  notes: string
  orderVersion: number
  task?: DeliveryTask | null
}) {
  const reason = input.notes.trim()
  if (input.task && reason.length < 3) {
    throw new Error('Add at least 3 characters explaining this reassignment.')
  }
  const slotId = input.task?.bookingSlotId && input.task.date === input.date && input.task.window === input.window
    ? input.task.bookingSlotId
    : await bookingSlotId(input.branchId, input.kind, input.date, input.window)
  const request: Json = {
    order_id: input.orderId,
    type: input.kind === 'Pickup' ? 'pickup' : 'delivery',
    booking_slot_id: slotId,
    assigned_staff_id: input.agentId,
    expected_order_version: input.orderVersion,
    reason,
  }
  if (input.task) {
    request['fulfillment_id'] = input.task.backendId || input.task.id
    request['expected_version'] = input.task.version
    request['expected_assignment_version'] = input.task.assignmentVersion
  }
  const { error } = await getSupabaseClient().rpc('assign_order_fulfillment', {
    p_request: request,
    p_request_id: crypto.randomUUID(),
  })
  if (error) throw error
}

export async function updateDeliveryTask(
  task: DeliveryTask,
  action: 'start' | 'fail' | 'branch_receive' | 'complete',
  reason: string,
) {
  const request: Json = {
    fulfillment_id: task.backendId || task.id,
    action,
    expected_version: task.version,
    expected_assignment_version: task.assignmentVersion,
    reason,
  }
  const { error } = await getSupabaseClient().rpc('update_order_fulfillment', {
    p_request: request,
    p_request_id: crypto.randomUUID(),
  })
  if (error) throw error
}

export async function cancelDeliveryOrder(order: AdminOrder, reason: string) {
  const trimmedReason = reason.trim()
  if (trimmedReason.length < 3) throw new Error('Enter a cancellation reason.')
  const { error } = await getSupabaseClient().rpc('update_order_processing', {
    p_request: {
      order_id: order.backendId || order.id,
      action: 'cancel',
      expected_version: order.version ?? 1,
      reason: trimmedReason,
    },
    p_request_id: crypto.randomUUID(),
  })
  if (error) throw error
}
