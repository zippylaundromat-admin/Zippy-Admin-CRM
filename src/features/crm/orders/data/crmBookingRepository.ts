import { getSupabaseClient } from '@/lib/supabase/client'
import type { NewOrderInput } from '@/types/admin'
import type { CrmAddress } from '../../customers/data/serviceAreas'

export function bookingRequest(order: NewOrderInput, addressId: string | undefined) {
  return {
    branch_id: order.branchId, customer_id: order.customerId,
    handover_mode: order.mode === 'Pickup & delivery' ? 'doorstep' : 'counter',
    ...(addressId ? { address_id: addressId } : {}),
    items: order.lines.map(line => ({ service_id: line.itemId, quantity: line.quantity })),
    bag_count: order.bagCount, instructions: order.notes.trim(),
    requested_ready_at: `${order.dueDate}T23:59:59+05:30`,
    ...(order.discountValue > 0 ? {
      manual_discount_type: order.discountType === 'fixed' ? 'fixed' : 'percentage',
      ...(order.discountType === 'fixed'
        ? { manual_discount_amount_paise: Math.round(order.discountValue * 100) }
        : { manual_discount_rate_bps: Math.round(order.discountValue * 100) }),
      manual_discount_reason: order.discountReason.trim(),
    } : {}),
    ...(order.extraCharge > 0 ? {
      extra_charge_paise: Math.round(order.extraCharge * 100),
      extra_charge_reason: order.notes.trim(),
    } : {}),
  }
}

export type BookingRequest = ReturnType<typeof bookingRequest>
export type CrmBookingSlot = { id: string; starts_at: string; ends_at: string }
export type BookingQuote = {
  price_token: string; subtotal_paise: number; discount_paise: number; tax_paise: number; total_paise: number
  scheduled_start: string
  items: { service_id: string | null; position: number; description: string; line_type: string; quantity: number; billing_unit: string | null; amount_paise: number }[]
}
export type BookingAddress = CrmAddress & {
  state: string; latitude: number | null; longitude: number | null; isDefault: boolean
}

const messages: Record<string, string> = {
  no_available_branch_booking_slot: 'No available branch slot covers that time. Choose another appointment.',
  booking_slot_full: 'This booking slot is full. Choose another appointment.',
  dispatch_slot_full: 'This pickup slot is full. Choose another appointment.',
  customer_not_active_in_branch: 'Choose an active customer in this branch.',
  choose_active_rider_in_branch: 'Choose an active rider in this branch.',
  rider_unavailable: 'This rider is unavailable. Choose another rider.',
  address_outside_service_area: 'This saved address is outside the branch service area.',
  incomplete_booking_address: 'Enter the complete address, six-digit postcode, mobile number and map pin.',
  customer_address_access_denied: 'You cannot change addresses for this customer in the selected branch.',
  ready_date_before_turnaround: 'Choose a later due date for these services.',
  booking_quote_changed: 'Pricing or the booking slot changed. Review the updated quote and submit again.',
}

async function rpc(name: string, args: Record<string, unknown>) {
  const { data, error } = await getSupabaseClient().rpc(name, args)
  if (error) {
    const problem = new Error(messages[error.message] ?? error.message)
    throw Object.assign(problem, { definitive: /^(22|23|40|42|55)/.test(error.code ?? '') })
  }
  return data
}

export async function quoteBooking(order: BookingRequest, appointment: string | null): Promise<BookingQuote> {
  return rpc('crm_quote_booking', { p_order: order, p_appointment: appointment })
}

export async function readAvailableBookingSlots(branch: string, doorstep: boolean): Promise<CrmBookingSlot[]> {
  return rpc('crm_available_booking_slots', { p_branch: branch, p_mode: doorstep ? 'doorstep' : 'counter' })
}

export async function readBookingAddresses(branchId: string, customerId: string): Promise<BookingAddress[]> {
  return rpc('crm_booking_addresses', { p_branch: branchId, p_customer: customerId })
}

export async function saveBookingAddress(branchId: string, customerId: string, address: BookingAddress): Promise<BookingAddress> {
  const phone = address.phone.replace(/[\s()-]/g, '')
  return rpc('crm_save_booking_address', {
    p_branch: branchId, p_customer: customerId, p_id: address.id,
    p_data: {
      label: address.label.trim(), recipient_name: address.recipient.trim(),
      phone_e164: /^\d{10}$/.test(phone) ? '+91' + phone : phone,
      address_line: address.street.trim(), locality: address.locality.trim(), city: address.city.trim(),
      state: address.state.trim(), postal_code: address.pincode.trim(), landmark: address.landmark.trim(),
      latitude: address.latitude, longitude: address.longitude,
    },
  })
}

export async function bookingAttemptKey(profile: string, order: BookingRequest, appointment: string | null) {
  // Keep the existing null-rider key so already-submitted bookings are recoverable.
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([profile, order, appointment, null])))
  return 'zippy-crm-booking:' + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function createBooking(key: string, order: BookingRequest, appointment: string | null, quote?: BookingQuote) {
  const pending = sessionStorage.getItem(key)
  const attempt = pending ? JSON.parse(pending) as { id: string; token: string }
    : quote ? { id: crypto.randomUUID(), token: quote.price_token } : null
  if (!attempt) throw new Error('Review the latest quote before creating the order.')
  sessionStorage.setItem(key, JSON.stringify(attempt))
  let result
  try {
    result = await rpc('crm_place_booking', { p_order: order, p_appointment: appointment,
      p_price_token: attempt.token, p_request_id: attempt.id })
  } catch (problem) {
    if (problem instanceof Error && 'definitive' in problem && problem.definitive === true) {
      sessionStorage.removeItem(key)
    }
    throw problem
  }
  if (typeof result?.reference !== 'string') throw new Error('Could not confirm the saved booking. Retry with the same details.')
  return { reference: result.reference as string, clearAttempt: () => sessionStorage.removeItem(key) }
}
