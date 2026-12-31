import { getSupabaseClient } from '@/lib/supabase/client'
import type { NewOrderInput } from '@/types/admin'
import { bookingRequest } from '@/features/crm/orders/data/crmBookingRepository'

export type AdminBookingSlot = {
  id: string
  starts_at: string
  ends_at: string
  cutoff_at: string
}

export type AdminBookingQuote = {
  items: {
    catalog_item_id: string | null
    description: string
    line_type: string
    quantity: number
    billing_unit: string | null
    amount_paise: number
  }[]
  subtotal_paise: number
  discount_paise: number
  tax_paise: number
  total_paise: number
  scheduled_start: string
  scheduled_end: string
  earliest_ready_at: string
}

type Json = Record<string, unknown>
const object = (value: unknown): Json => value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {}

const bookingErrors: Record<string, string> = {
  no_available_branch_booking_slot: 'That appointment is no longer available. Choose another branch slot.',
  booking_slot_unavailable: 'That appointment is no longer available. Refresh the slots and choose another.',
  booking_slot_full: 'That appointment just filled up. Choose another branch slot.',
  catalog_price_unavailable: 'One or more selected services do not have an active price at this branch.',
  address_outside_service_area: 'The selected address is outside this branch’s service area.',
  saved_customer_address_required: 'Choose an active saved customer address for pickup and delivery.',
  invalid_service_quantity: 'Check the service minimum and quantity for this branch.',
  ready_date_before_turnaround: 'Choose a later ready date for these services and the selected appointment.',
  customer_unavailable: 'The selected customer is no longer active. Refresh customers and try again.',
  branch_unavailable: 'The selected branch is not active. Refresh branches and try again.',
  stale_record_version: 'The order changed while saving. Refresh and try again.',
}

function bookingError(message: string) {
  const code = Object.keys(bookingErrors).find(value => message.includes(value))
  return new Error(code ? bookingErrors[code]! : message || 'The order could not be saved. Refresh and try again.')
}

export function buildAdminBookingRequest(input: NewOrderInput, addressId: string | undefined, slotId: string) {
  return {
    ...bookingRequest(input, addressId),
    booking_slot_id: slotId,
    source_application: 'admin',
  }
}

export async function readAdminBookingSlots(branchId: string, handoverMode: NewOrderInput['mode']): Promise<AdminBookingSlot[]> {
  const now = new Date().toISOString()
  const { data, error } = await getSupabaseClient().from('branch_booking_slots')
    .select('id,starts_at,ends_at,cutoff_at')
    .eq('branch_id', branchId)
    .eq('fulfillment_type', handoverMode === 'Pickup & delivery' ? 'pickup' : 'counter_drop_off')
    .eq('is_active', true)
    .gt('cutoff_at', now)
    .gt('starts_at', now)
    .order('starts_at', { ascending: true })
  if (error) throw error
  return (data ?? []) as AdminBookingSlot[]
}

export async function quoteAdminBooking(request: ReturnType<typeof buildAdminBookingRequest>): Promise<AdminBookingQuote> {
  const { data, error } = await getSupabaseClient().rpc('quote_order', { p_request: request })
  if (error) throw bookingError(error.message)
  const quote = object(data)
  if (!Array.isArray(quote['items']) || !Number.isFinite(Number(quote['total_paise']))) {
    throw new Error('Supabase did not return an authoritative order quote. Refresh and try again.')
  }
  return quote as unknown as AdminBookingQuote
}

export async function adminBookingAttemptKey(request: ReturnType<typeof buildAdminBookingRequest>) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(request)))
  return 'zippy-admin-order:' + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function placeAdminBooking(key: string, request: ReturnType<typeof buildAdminBookingRequest>) {
  const pending = sessionStorage.getItem(key)
  const requestId = pending ? (object(JSON.parse(pending))['id'] as string | undefined) : crypto.randomUUID()
  if (!requestId) throw new Error('Could not prepare a safe order retry. Refresh and submit again.')
  if (!pending) sessionStorage.setItem(key, JSON.stringify({ id: requestId }))

  const { data, error } = await getSupabaseClient().rpc('place_order', {
    p_request: request,
    p_request_id: requestId,
  })
  if (error) throw bookingError(error.message)
  const result = object(data)
  if (typeof result['order_id'] !== 'string' || typeof result['order_number'] !== 'string') {
    throw new Error('Supabase did not confirm the created order. Retry with the same details to safely recover it.')
  }
  return { orderId: result['order_id'], reference: result['order_number'] }
}

export function clearAdminBookingAttempt(key: string) {
  sessionStorage.removeItem(key)
}
