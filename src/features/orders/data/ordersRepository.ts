import { getSupabaseClient } from '@/lib/supabase/client'
import type { AdminOrder, AdminOrderStatus } from '@/types/admin'

type Json = Record<string, unknown>
const object = (value: unknown): Json => value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {}
const string = (value: unknown) => typeof value === 'string' ? value : ''
const number = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0
const rows = (value: unknown): Json[] => Array.isArray(value) ? value.map(object) : []
const money = (value: unknown) => number(value) / 100
const address = (value: unknown) => {
  if (typeof value === 'string') return value
  const row = object(value)
  return [...new Set(['address_line', 'building', 'street', 'locality', 'city', 'state', 'postal_code'].map(key => string(row[key])).filter(Boolean))].join(', ')
}
const statuses: Record<string, AdminOrderStatus> = {
  placed: 'Pending', confirmed: 'Pending', scheduled: 'Pending', picked_up: 'Pending',
  received: 'In progress', cleaning: 'In progress', quality_check: 'In progress',
  ready: 'Ready', out_for_delivery: 'Out for delivery', delivered: 'Delivered', cancelled: 'Cancelled', rejected: 'Rejected',
}
export async function readCrmOrderProgress(ids: string[]) {
  const client = getSupabaseClient()
  const { data, error } = await client.from('orders')
    .select('id,version,processing_status,cancellation_reason,rejection_reason,expected_ready_at,requested_ready_at')
    .in('id', ids)
  if (error) throw error
  return rows(data).flatMap(row => {
    const processingStatus = string(row['processing_status'])
    const status = statuses[processingStatus]
    return status ? [{
      backendId: string(row['id']), version: number(row['version']), processingStatus, status,
      cancellationReason: string(row['cancellation_reason']),
      rejectionReason: string(row['rejection_reason']),
      dueDate: string(row['expected_ready_at']) || string(row['requested_ready_at']),
    }] : []
  })
}

/**
 * Advance the branch processing state through the protected Supabase RPC.
 * The CRM must send the backend order id and version so stale views cannot
 * overwrite a newer stage transition.
 */
export async function updateCrmOrderProcessing(input: {
  orderId: string
  expectedVersion: number
  action: 'accept' | 'reject' | 'confirm' | 'receive' | 'start_cleaning' | 'quality_check' | 'ready' | 'dispatch' | 'complete_counter' | 'cancel'
  reason?: string
  counterHandoverConfirmed?: boolean
}) {
  const request: Json = {
    order_id: input.orderId,
    expected_version: input.expectedVersion,
    action: input.action,
    ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
    ...(input.counterHandoverConfirmed !== undefined ? { counter_handover_confirmed: input.counterHandoverConfirmed } : {}),
  }
  const { data, error } = await getSupabaseClient().rpc('update_order_processing', {
    p_request: request,
    p_request_id: crypto.randomUUID(),
  })
  if (error) throw error
  return object(data)
}
function mapOrder(row: Json): AdminOrder {
  const items = rows(row['items']), amounts = object(row['amounts']), customer = object(row['customer_snapshot']), branch = object(row['branch_snapshot'])
  const processing = string(row['processing_status'])
  if (!statuses[processing]) throw new Error('Unsupported booking status. Refresh after updating the workspace.')
  const serviceItems = items.filter(item => !['discount', 'tax', 'adjustment'].includes(string(item['line_type'])))
  const lines = serviceItems.map(item => ({
    itemId: string(item['service_id']) || string(item['id']), ...(string(item['id']) ? { backendItemId: string(item['id']) } : {}), code: string(item['service_code_snapshot']),
    name: string(item['description']), unit: (['kg', 'piece'].includes(string(item['billing_unit'])) ? item['billing_unit'] : 'item') as 'kg' | 'piece' | 'item',
    quantity: number(item['actual_quantity'] ?? item['estimated_quantity']), rate: money(item['unit_price_paise']), amount: money(item['amount_paise']),
  }))
  const subtotal = lines.reduce((sum, line) => sum + line.amount, 0)
  const total = amounts['invoice_total_paise'] == null ? money(items.reduce((sum, item) => sum + number(item['amount_paise']), 0)) : money(amounts['invoice_total_paise'])
  const discount = -money(items.filter(item => item['line_type'] === 'discount').reduce((sum, item) => sum + number(item['amount_paise']), 0))
  const tax = money(items.filter(item => item['line_type'] === 'tax').reduce((sum, item) => sum + number(item['amount_paise']), 0))
  const extraCharge = money(items.filter(item => item['line_type'] === 'adjustment').reduce((sum, item) => sum + number(item['amount_paise']), 0))
  return {
    id: string(row['customer_reference']) || string(row['order_number']) || string(row['id']),
    backendId: string(row['id']), orderNumber: string(row['order_number']), processingStatus: processing,
    sourceApplication: string(row['source_application']), creatorName: string(row['creator_name']), version: number(row['version']),
    balanceDue: money(amounts['due_paise']),
    walletUsed: money(amounts['wallet_used_paise']), walletBalance: money(amounts['wallet_balance_paise']),
    branchId: string(row['branch_id']), customerId: string(row['customer_id']), itemId: lines[0]?.itemId ?? '',
    quantity: lines.reduce((sum, line) => sum + line.quantity, 0), unit: lines[0]?.unit ?? 'item',
    serviceName: lines.map(line => line.name).join(', '), total, paid: money(amounts['paid_paise']), paidAt: string(amounts['paid_at']),
    createdAt: string(row['created_at']), dueDate: string(row['expected_ready_at']) || string(row['requested_ready_at']),
    status: statuses[processing]!, mode: row['handover_mode'] === 'counter' ? 'Branch drop-off' : 'Pickup & delivery',
    lines, subtotal, discount, tax, discountReason: string(row['manual_discount_reason']), extraCharge,
    invoiceNumber: string(amounts['invoice_number']), invoiceIssued: amounts['invoice_issued'] === true,
    refunded: money(amounts['refunded_paise']), bagCount: number(row['bag_count']), notes: string(row['instructions']), cancellationReason: string(row['cancellation_reason']), rejectionReason: string(row['rejection_reason']),
    snapshot: { customer: string(customer['full_name']),
      recipient: string(object(row['pickup_address_snapshot'])['recipient_name']) || string(object(row['delivery_address_snapshot'])['recipient_name']) || string(customer['full_name']),
      phone: string(customer['phone_e164']),
      address: address(row['delivery_address_snapshot'] ?? row['pickup_address_snapshot']), branch: string(branch['name']), branchAddress: address(branch['address']),
      pickupAddress: address(row['pickup_address_snapshot']), deliveryAddress: address(row['delivery_address_snapshot']) },
    history: rows(row['events']).map(event => ({ id: string(event['id']), at: string(event['occurred_at']),
      eventType: string(event['event_type']), fulfillmentId: string(event['fulfillment_id']), status: string(event['new_status']),
      title: string(event['event_type']).replace(/_/g, ' '), detail: string(object(event['details'])['reason']) || string(event['new_status']).replace(/_/g, ' '), actor: string(event['actor_id']) || 'System' })),
  }
}
export async function readWorkspaceOrders(workspace: 'admin' | 'crm'): Promise<AdminOrder[]> {
  const client = getSupabaseClient()
  const { data: auth, error: authError } = await client.auth.getSession()
  if (authError) throw authError
  if (!auth.session) return []
  const orders = new Map<string, AdminOrder>()
  let beforeAt: string | null = null, beforeId: string | null = null
  for (;;) {
    const { data, error } = await client.rpc('workspace_orders', { p_workspace: workspace, p_before_at: beforeAt, p_before_id: beforeId })
    if (error) throw new Error('Unable to load Supabase bookings. Check workspace access and the workspace_orders migration.')
    if (!Array.isArray(data)) throw new Error('Invalid Supabase booking response.')
    const page = rows(data)
    for (const row of page) { const order = mapOrder(row); orders.set(order.backendId!, order) }
    if (page.length < 200) break
    const last = page[page.length - 1]!, nextAt = string(last['created_at']), nextId = string(last['id'])
    if (!nextAt || !nextId || (nextAt === beforeAt && nextId === beforeId)) throw new Error('Invalid booking pagination cursor.')
    beforeAt = nextAt; beforeId = nextId
  }
  // Never publish data read across an account switch.
  const { data: current, error } = await client.auth.getSession()
  if (error || current.session?.user.id !== auth.session.user.id) throw new Error('Workspace session changed. Refresh bookings.')
  return [...orders.values()]
}
export function bookingOrigin(order: AdminOrder) {
  return { source: order.sourceApplication === 'partner' ? 'Rider Booking' : ['customer', 'website'].includes(order.sourceApplication ?? '') ? 'Customer App' : 'Counter',
    partnerId: '', partner: order.sourceApplication === 'partner' && order.creatorName ? `Created by ${order.creatorName}` : '', confirmation: order.processingStatus === 'placed' ? 'Unconfirmed' : 'Confirmed' }
}
