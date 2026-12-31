import { getSupabaseClient } from '@/lib/supabase/client'
import type { Payment, PaymentMethod } from '@/types/admin'
import { shiftDay } from '@/utils/date'

type Json = Record<string, unknown>
const object = (value: unknown): Json => value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {}
const string = (value: unknown) => typeof value === 'string' ? value : ''
const amount = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) / 100 : 0
const methods: Record<string, PaymentMethod> = { cash: 'Cash', upi: 'UPI', card: 'Card', bank_transfer: 'Bank transfer', wallet: 'Wallet' }

/** Read successful order receipts through the existing payments RLS policy. */
export async function readCrmOverviewPayments(from: string, to: string): Promise<Payment[]> {
  const client = getSupabaseClient()
  const { data: initial, error: initialError } = await client.auth.getSession()
  if (initialError) throw initialError
  if (!initial.session) return []

  const result: Payment[] = []
  const pageSize = 500
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await client.from('payments')
      .select('id,order_id,customer_id,branch_id,purpose,amount_paise,method,status,external_reference,created_at')
      .eq('purpose', 'order').eq('status', 'succeeded')
      .gte('created_at', `${from}T00:00:00+05:30`).lt('created_at', `${shiftDay(to, 1)}T00:00:00+05:30`)
      .order('created_at', { ascending: false }).order('id', { ascending: false })
      .range(offset, offset + pageSize - 1)
    if (error) throw error
    const rows = Array.isArray(data) ? data : []
    result.push(...rows.flatMap(value => {
      const row = object(value), method = methods[string(row['method'])]
      if (!method || !string(row['order_id'])) return []
      return [{
        id: string(row['id']), orderId: string(row['order_id']), customerId: string(row['customer_id']),
        branchId: string(row['branch_id']), purpose: 'Order', amount: amount(row['amount_paise']),
        method, status: 'Succeeded', reference: string(row['external_reference']), createdAt: string(row['created_at']),
      } satisfies Payment]
    }))
    if (rows.length < pageSize) break
  }

  const { data: current, error } = await client.auth.getSession()
  if (error || current.session?.user.id !== initial.session.user.id) throw new Error('Workspace session changed. Refresh collections.')
  return result
}
