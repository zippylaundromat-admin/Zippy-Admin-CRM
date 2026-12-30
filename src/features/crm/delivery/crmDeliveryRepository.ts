import { getSupabaseClient } from '@/lib/supabase/client'
import type { AdminOrder, DeliveryAgent, DeliveryTask } from '@/types/admin'
import { dayKey } from '@/utils/date'

type RemoteRoute = {
  id: string; order_id: string; branch_id: string; type: 'pickup' | 'delivery'
  staff_id: string | null; status: string; starts_at: string; slot_id: string | null
  version: number; assignment_version: number; response_at: string | null
  arrived_at: string | null; completed_at: string | null; handover_at: string | null
  branch_received_at: string | null
  branch_receipt_ready?: boolean
  ends_at?: string
  attempt?: number
  accepted_at?: string | null
  rider_name?: string | null
  rider_phone?: string | null
  handover_photo_id?: string | null
  branch_photo_id?: string | null
  branch_offered_at?: string | null
  outcome_reason: string | null; response_reason: string | null
  confirmed_bags: number | null; confirmed_garments: number | null
}
type RemoteRider = {
  id: string; name: string; phone: string | null; branch_id: string; branch_name?: string | null
  capacity: number; available: boolean; active_task_count?: number; completed_task_count?: number; task_count?: number
}
export type CrmRoute = DeliveryTask & {
  remoteStatus: string
  time: string
  arrivedAt: string | null
  responseAt: string | null
  responseReason: string
  startsAt: string
  endsAt: string
  attempt: number
  acceptedAt: string | null
  completedAt: string | null
  riderName: string
  riderPhone: string
  handoverPhotoId: string | null
  branchPhotoId: string | null
  branchOfferedAt: string | null
}

export function windowForTime(time: string): DeliveryTask['window'] {
  if (time < '12:00') return 'Morning · 9 AM–12 PM'
  if (time < '16:00') return 'Afternoon · 12–4 PM'
  return 'Evening · 4–8 PM'
}

function taskStatus(status: string): DeliveryTask['status'] {
  switch (status) {
    case 'on_the_way': case 'arrived': case 'customer_handover': return 'On route'
    case 'completed': case 'branch_received': return 'Completed'
    case 'failed': case 'rejected': case 'rescheduled': return 'Failed'
    case 'cancelled': return 'Cancelled'
    default: return 'Scheduled'
  }
}

export async function readCrmDelivery(orders: AdminOrder[]) {
  const { data, error } = await getSupabaseClient().rpc('crm_delivery_workspace')
  if (error) throw new Error(error.message)
  if (!Array.isArray(data?.routes) || !Array.isArray(data?.riders)) {
    throw new Error('The delivery workspace did not return valid records.')
  }
  const knownOrders = new Map(orders.map(order => [order.backendId, order]))
  const riders: DeliveryAgent[] = (data.riders as RemoteRider[]).map(rider => ({
    id: rider.id, name: rider.name, phone: rider.phone ?? '', branchId: rider.branch_id,
    branchName: rider.branch_name ?? '', capacity: rider.capacity,
    activeTaskCount: rider.active_task_count ?? 0, completedTaskCount: rider.completed_task_count ?? 0,
    taskCount: rider.task_count ?? (rider.active_task_count ?? 0) + (rider.completed_task_count ?? 0),
    status: rider.available ? 'Available' : 'Off duty',
  }))
  const routes: CrmRoute[] = []
  for (const row of data.routes as RemoteRoute[]) {
    const order = knownOrders.get(row.order_id)
    if (!order || order.branchId !== row.branch_id) continue
    const date = new Date(row.starts_at)
    const time = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).format(date)
    routes.push({
      id: row.id, backendId: row.id, backendOrderId: row.order_id, orderId: order.id,
      branchId: row.branch_id, agentId: row.staff_id ?? '', kind: row.type === 'pickup' ? 'Pickup' : 'Delivery',
      status: taskStatus(row.status), remoteStatus: row.status, date: dayKey(date), time,
      window: windowForTime(time), notes: row.outcome_reason ?? row.response_reason ?? '',
      history: row.completed_at ? [{ id: row.id, at: row.completed_at, title: 'Completed', detail: '', actor: 'Supabase' }] : [],
      version: row.version, assignmentVersion: row.assignment_version,
      arrivedAt: row.arrived_at, responseAt: row.response_at, responseReason: row.response_reason ?? '',
      startsAt: row.starts_at, endsAt: row.ends_at ?? '', attempt: row.attempt ?? 0,
      acceptedAt: row.accepted_at ?? null, completedAt: row.completed_at,
      riderName: row.rider_name ?? '', riderPhone: row.rider_phone ?? '',
      handoverPhotoId: row.handover_photo_id ?? null, branchPhotoId: row.branch_photo_id ?? null,
      branchOfferedAt: row.branch_offered_at ?? null,
      ...(row.slot_id ? { bookingSlotId: row.slot_id } : {}),
      ...(row.branch_received_at ? { branchReceivedAt: row.branch_received_at } : {}),
      ...(row.branch_receipt_ready !== undefined ? { branchReceiptReady: row.branch_receipt_ready } : {}),
      ...(row.handover_at ? {
        handover: { verifiedAt: row.handover_at, actor: row.staff_id ?? '', bags: row.confirmed_bags ?? 0,
          garments: row.confirmed_garments ?? 0, photo: '', notes: '' },
      } : {}),
    })
  }
  return { riders, routes }
}

export async function assignCrmRider(input: {
  order: AdminOrder; task?: CrmRoute; mode: 'Pickup' | 'Drop' | 'Both'; staffId: string
  date: string; time: string; notes: string; requestId: string
}) {
  const { order, task, mode, staffId, date, time, notes } = input
  if (!order.backendId || order.version == null) throw new Error('Refresh this booking before assigning a rider.')
  const { data, error } = await getSupabaseClient().rpc('crm_assign_rider', {
    p_request_id: input.requestId,
    p_request: {
      order_id: order.backendId, mode: mode.toLowerCase(), type: mode === 'Pickup' ? 'pickup' : 'delivery',
      appointment: `${date}T${time}:00+05:30`, expected_order_version: order.version,
      assigned_staff_id: staffId, reason: notes.trim() || (task?.agentId ? 'CRM rider reassignment' : 'CRM rider assignment'),
      ...(task ? { fulfillment_id: task.id, expected_version: task.version, expected_assignment_version: task.assignmentVersion } : {}),
    },
  })
  if (error) throw new Error(error.message)
  if (typeof data?.fulfillment_id !== 'string') throw new Error('The assignment could not be confirmed.')
  return data.fulfillment_id as string
}
