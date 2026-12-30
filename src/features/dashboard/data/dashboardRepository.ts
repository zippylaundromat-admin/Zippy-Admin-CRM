import { getSupabaseClient } from '@/lib/supabase/client'
import type { Payment, Refund } from '@/types/admin'
import { dayKey } from '@/utils/date'

type Json = Record<string, unknown>

const object = (value: unknown): Json =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Json)
    : {}
const string = (value: unknown) => (typeof value === 'string' ? value : '')
const number = (value: unknown) =>
  Number.isFinite(Number(value)) ? Number(value) : 0
const money = (value: unknown) => number(value) / 100
const rows = (value: unknown): Json[] =>
  Array.isArray(value) ? value.map(object) : []

const paymentMethod = (value: unknown): Payment['method'] => {
  switch (string(value).toLowerCase()) {
    case 'upi':
      return 'UPI'
    case 'card':
      return 'Card'
    case 'bank_transfer':
      return 'Bank transfer'
    case 'wallet':
      return 'Wallet'
    default:
      return 'Cash'
  }
}

const paymentStatus = (value: unknown): Payment['status'] | null => {
  switch (string(value).toLowerCase()) {
    case 'succeeded':
      return 'Succeeded'
    case 'failed':
      return 'Failed'
    case 'cancelled':
      return 'Cancelled'
    default:
      return null
  }
}

const dateOf = (row: Json) =>
  string(row['verified_at']) || string(row['created_at'])

/**
 * Reads the dashboard's financial facts through the normal staff Supabase
 * session. RLS remains the source of truth for which payments are visible.
 */
export async function readDashboardFinance(): Promise<{
  payments: Payment[]
  refunds: Refund[]
}> {
  const client = getSupabaseClient()
  const { data: auth, error: authError } = await client.auth.getSession()
  if (authError) throw authError
  if (!auth.session) return { payments: [], refunds: [] }

  const all: Json[] = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await client
      .from('payments')
      .select(
        'id,created_at,verified_at,customer_id,branch_id,order_id,purpose,method,status,amount_paise,external_reference,original_payment_id,refund_destination,reason',
      )
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .range(offset, offset + 999)
    if (error) throw error
    const page = rows(data)
    all.push(...page)
    if (page.length < 1000) break
  }

  // Never publish rows read across an account switch.
  const { data: current, error: currentError } = await client.auth.getSession()
  if (currentError || current.session?.user.id !== auth.session.user.id) {
    throw new Error('Dashboard session changed. Refresh the dashboard.')
  }

  const payments: Payment[] = []
  const refunds: Refund[] = []
  for (const row of all) {
    const status = paymentStatus(row['status'])
    if (string(row['purpose']).toLowerCase() === 'refund') {
      if (status !== 'Succeeded') continue
      refunds.push({
        id: string(row['id']),
        paymentId: string(row['original_payment_id']) || string(row['id']),
        orderId: string(row['order_id']),
        customerId: string(row['customer_id']),
        branchId: string(row['branch_id']),
        amount: money(row['amount_paise']),
        destination:
          string(row['refund_destination']).toLowerCase() === 'original_method'
            ? 'Original method'
            : 'Wallet',
        reason: string(row['reason']) || 'Refund',
        createdAt: dateOf(row),
      })
      continue
    }
    if (!status) continue
    payments.push({
      id: string(row['id']),
      orderId: string(row['order_id']),
      customerId: string(row['customer_id']),
      branchId: string(row['branch_id']),
      purpose:
        string(row['purpose']).toLowerCase() === 'order'
          ? 'Order'
          : 'Wallet top-up',
      amount: money(row['amount_paise']),
      method: paymentMethod(row['method']),
      status,
      reference: string(row['external_reference']) || string(row['id']),
      createdAt: dateOf(row),
    })
  }
  return { payments, refunds }
}

export function dashboardNetCollections(
  payments: Payment[],
  refunds: Refund[],
  branchId: string,
  day?: string,
  fromDay?: string,
) {
  const paid = payments
    .filter(
      (row) =>
        row.status === 'Succeeded' &&
        row.method !== 'Wallet' &&
        (branchId === 'all' || row.branchId === branchId) &&
        (!day || dayKey(new Date(row.createdAt)) === day) &&
        (!fromDay || dayKey(new Date(row.createdAt)) >= fromDay),
    )
    .reduce((sum, row) => sum + row.amount, 0)
  const refunded = refunds
    .filter(
      (row) =>
        row.destination === 'Original method' &&
        (branchId === 'all' || row.branchId === branchId) &&
        (!day || dayKey(new Date(row.createdAt)) === day) &&
        (!fromDay || dayKey(new Date(row.createdAt)) >= fromDay),
    )
    .reduce((sum, row) => sum + row.amount, 0)
  return Math.round((paid - refunded) * 100) / 100
}
