import { getSupabaseClient } from '@/lib/supabase/client'
import type { Payment, PaymentMethod } from '@/types/admin'
import { shiftDay } from '@/utils/date'

type PaymentRow = {
  id: string
  order_id: string | null
  customer_id: string
  branch_id: string
  purpose: string
  amount_paise: number
  method: string
  status: string
  external_reference: string | null
  collection_source: string
  fulfillment_id: string | null
  collected_by: string | null
  reconciled_at: string | null
  reconciled_by: string | null
  created_at: string
}

export interface CrmCollectionReceipt extends Payment {
  collectionSource: 'customer' | 'rider' | 'counter' | 'gateway' | 'internal'
  fulfillmentId: string | null
  collectedBy: string | null
  reconciledAt: string | null
  reconciledBy: string | null
}

const methods: Record<string, PaymentMethod> = {
  cash: 'Cash', upi: 'UPI', card: 'Card', bank_transfer: 'Bank transfer', wallet: 'Wallet',
}
const sources = new Set(['customer', 'rider', 'counter', 'gateway', 'internal'])

/** Reads receipts for the selected IST dates. Supabase RLS remains the source of branch scope. */
export async function readCrmCollectionReceipts(from: string, to: string): Promise<CrmCollectionReceipt[]> {
  const client = getSupabaseClient()
  const { data: initial, error: sessionError } = await client.auth.getSession()
  if (sessionError) throw sessionError
  if (!initial.session) throw new Error('Your CRM session has expired. Sign in again to view collections.')

  const result: CrmCollectionReceipt[] = []
  const pageSize = 500
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client.from('payments')
      .select('id,order_id,customer_id,branch_id,purpose,amount_paise,method,status,external_reference,collection_source,fulfillment_id,collected_by,reconciled_at,reconciled_by,created_at')
      .eq('purpose', 'order')
      .eq('status', 'succeeded')
      .gte('created_at', `${from}T00:00:00+05:30`)
      .lt('created_at', `${shiftDay(to, 1)}T00:00:00+05:30`)
      .order('created_at', { ascending: false }).order('id', { ascending: false })
      .range(offset, offset + pageSize - 1)
    if (error) throw new Error('Unable to load branch-authorized Supabase receipts.')
    const rows = Array.isArray(data) ? data as PaymentRow[] : []
    result.push(...rows.flatMap(row => {
      const method = methods[row.method]
      if (!method || !row.order_id || !sources.has(row.collection_source)) return []
      return [{
        id: row.id, orderId: row.order_id, customerId: row.customer_id, branchId: row.branch_id,
        purpose: 'Order' as const, amount: Number(row.amount_paise) / 100, method, status: 'Succeeded' as const,
        reference: row.external_reference ?? '', createdAt: row.created_at,
        collectionSource: row.collection_source as CrmCollectionReceipt['collectionSource'],
        fulfillmentId: row.fulfillment_id, collectedBy: row.collected_by,
        reconciledAt: row.reconciled_at, reconciledBy: row.reconciled_by,
      }]
    }))
    if (rows.length < pageSize) break
  }

  const { data: current, error } = await client.auth.getSession()
  if (error || current.session?.user.id !== initial.session.user.id) throw new Error('Workspace session changed. Refresh Collections.')
  return result
}

/** Confirms an existing rider cash receipt; this updates reconciliation only and creates no payment. */
export async function confirmCrmRiderCashReceived(input: { receipt: CrmCollectionReceipt; reason: string; requestId: string }) {
  const reason = input.reason.trim()
  if (reason.length < 5 || reason.length > 500) throw new Error('Enter a confirmation note of 5–500 characters.')
  if (input.receipt.collectionSource !== 'rider' || input.receipt.method !== 'Cash' || !input.receipt.fulfillmentId || !input.receipt.collectedBy) {
    throw new Error('This is not an eligible rider cash receipt.')
  }
  if (input.receipt.reconciledAt) throw new Error('This cash receipt was already confirmed. Refresh the receipt history.')

  const { data, error } = await getSupabaseClient().rpc('reconcile_rider_receipt', {
    p_request_id: input.requestId,
    p_request: { payment_id: input.receipt.id, reason },
  })
  if (error) {
    if (error.message.includes('receipt_already_reconciled')) throw new Error('This cash receipt was already confirmed. Refresh the receipt history.')
    if (error.message.includes('collector_cannot_reconcile_own_receipt')) throw new Error('The rider who collected this cash cannot confirm its receipt at the branch.')
    if (error.message.includes('permission_denied')) throw new Error('Your Admin role needs Payments · Reconcile permission for this branch.')
    throw new Error(error.message || 'Unable to confirm cash received.')
  }
  if (!data || data.payment_id !== input.receipt.id || data.branch_id !== input.receipt.branchId || typeof data.reconciled_at !== 'string') {
    throw new Error('Supabase did not confirm this receipt. Refresh cash settlements before retrying.')
  }
  return { reconciledAt: data.reconciled_at as string }
}
