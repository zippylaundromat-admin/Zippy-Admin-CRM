import { getSupabaseClient } from '@/lib/supabase/client'
import type { AdminOrder, PaymentMethod } from '@/types/admin'

const methodValue: Record<Exclude<PaymentMethod, 'Wallet'>, string> = {
  Cash: 'cash', UPI: 'upi', Card: 'card', 'Bank transfer': 'bank_transfer',
}

function normalizeReference(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, '')
}

/** Records a CRM order payment through the existing permission-checked RPC. */
export async function recordCrmOrderPayment(input: {
  order: AdminOrder
  amountPaise: number
  method: Exclude<PaymentMethod, 'Wallet'>
  reference: string
  fulfillmentId?: string
  isDeposit: boolean
  requestId: string
}) {
  if (!input.order.backendId || !input.order.customerId || !input.order.branchId) {
    throw new Error('This order is missing its Supabase payment context. Refresh the order and try again.')
  }

  const client = getSupabaseClient()
  const normalizedReference = normalizeReference(input.reference)
  const { data: duplicate, error: lookupError } = await client.from('payments')
    .select('id,order_id,amount_paise,method,status')
    .eq('branch_id', input.order.branchId)
    .eq('normalized_external_reference', normalizedReference)
    .in('status', ['pending', 'succeeded'])
    .limit(1)
    .maybeSingle()
  if (lookupError) throw new Error('Unable to check this receipt reference in the branch payment history.')
  if (duplicate) {
    if (duplicate.order_id === input.order.backendId && Number(duplicate.amount_paise) === input.amountPaise && duplicate.method === methodValue[input.method]) {
      return { paymentId: String(duplicate.id), status: duplicate.status as 'pending' | 'succeeded' }
    }
    throw new Error('This receipt or transaction reference is already recorded in this branch. Check payment history before retrying.')
  }

  const { data, error } = await client.rpc('record_order_payment', {
    p_request_id: input.requestId,
    p_request: {
      order_id: input.order.backendId,
      customer_id: input.order.customerId,
      branch_id: input.order.branchId,
      purpose: 'order',
      method: methodValue[input.method],
      amount_paise: input.amountPaise,
      reference: input.reference.trim(),
      ...(input.fulfillmentId ? { fulfillment_id: input.fulfillmentId } : {}),
      is_deposit: input.isDeposit,
      expected_order_version: input.order.version ?? 1,
    },
  })
  if (error) {
    if (error.message.includes('payment_exceeds_order_balance')) {
      throw new Error('The outstanding balance changed. Refresh the order and enter an amount within the current balance.')
    }
    if (error.message.includes('payments_successful_reference_unique') || error.code === '23505') {
      throw new Error('This receipt or transaction reference was just recorded. Refresh payment history before retrying.')
    }
    if (error.message.includes('stale_record_version')) {
      throw new Error('The order changed while recording this payment. Refresh and try again.')
    }
    throw new Error(error.message || 'Unable to record this payment.')
  }
  if (!data || typeof data.payment_id !== 'string' || !['pending', 'succeeded'].includes(String(data.status))) {
    throw new Error('Supabase did not confirm the payment record. Refresh payment history before retrying.')
  }
  if (data.branch_id !== input.order.branchId) {
    throw new Error('The payment response branch did not match this order. Refresh payment history before retrying.')
  }
  return { paymentId: data.payment_id, status: data.status as 'pending' | 'succeeded' }
}
