import { getSupabaseClient } from '@/lib/supabase/client'

export interface WalletEntry {
  id: string; customerId: string; branchId: string; createdAt: string
  amount: number; kind: string; note: string; reason: string; sourceEntryId: string | null; expiresAt: string | null
  orderId: string | null; paymentId: string | null
}
export interface WalletHold { customerId: string; branchId: string; amount: number }

export async function readCrmWalletEntries(): Promise<{ entries: WalletEntry[]; holds: WalletHold[] }> {
  const client = getSupabaseClient()
  const { data: auth, error: authError } = await client.auth.getSession()
  if (authError) throw authError
  if (!auth.session) throw new Error('Your CRM session has expired. Sign in again to view wallets.')
  const entries: WalletEntry[] = []
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await client.from('customer_balance_entries')
      .select('id,customer_id,branch_id,order_id,payment_id,created_at,amount_paise,entry_type,description,reason,source_entry_id,expires_at')
      .eq('balance_type', 'wallet').order('created_at', { ascending: false }).order('id', { ascending: false })
      .range(offset, offset + 499)
    if (error) throw error
    const page = data ?? []
    entries.push(...page.map(row => ({ id: row.id, customerId: row.customer_id, branchId: row.branch_id,
      createdAt: row.created_at, amount: Number(row.amount_paise) / 100, kind: row.entry_type,
      note: row.description, reason: row.reason, sourceEntryId: row.source_entry_id, expiresAt: row.expires_at,
      orderId: row.order_id, paymentId: row.payment_id })))
    if (page.length < 500) break
  }
  const holds: WalletHold[] = []
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await client.from('orders').select('customer_id,branch_id,wallet_reserved_paise,wallet_reserved_until')
      .gt('wallet_reserved_paise', 0).gt('wallet_reserved_until', new Date().toISOString()).range(offset, offset + 499)
    if (error) throw error
    const page = data ?? []
    holds.push(...page.map(row => ({ customerId: row.customer_id, branchId: row.branch_id, amount: Number(row.wallet_reserved_paise) / 100 })))
    if (page.length < 500) break
  }
  const { data: current, error } = await client.auth.getSession()
  if (error || current.session?.user.id !== auth.session.user.id) throw new Error('CRM session changed. Refresh wallets.')
  return { entries, holds }
}

export async function recordCrmWalletChange(input: { customerId: string; branchId: string; amount: number; reason: string; action: 'topup' | 'credit' | 'debit'; requestId: string }) {
  const amountPaise = Math.round(input.amount * 100)
  if (!Number.isFinite(input.amount) || amountPaise <= 0 || Math.abs(input.amount * 100 - amountPaise) > 0.000001) throw new Error('Enter a valid amount in rupees and paise.')
  if (input.reason.trim().length < 3) throw new Error('Enter a reason of at least three characters.')
  const client = getSupabaseClient()
  const { data, error } = input.action === 'topup'
    ? await client.rpc('record_order_payment', { p_request_id: input.requestId, p_request: {
      order_id: null, customer_id: input.customerId, branch_id: input.branchId, purpose: 'wallet_top_up', method: 'cash',
      amount_paise: amountPaise, reference: input.reason.trim(), fulfillment_id: null, is_deposit: false, expected_order_version: null,
    } })
    : await client.rpc('adjust_customer_wallet', { p_request_id: input.requestId, p_request: {
      customer_id: input.customerId, branch_id: input.branchId, balance_type: 'wallet',
      amount_paise: input.action === 'debit' ? -amountPaise : amountPaise, reason: input.reason.trim(),
    } })
  if (error) {
    if (error.message.includes('cash_wallet_top_up_disabled')) {
      throw new Error('Cash wallet top-ups are currently disabled. Please contact support.')
    }
    throw new Error(error.message)
  }
  if (!data || data.branch_id !== input.branchId) throw new Error('Supabase did not confirm this wallet change. Refresh before retrying.')
  return data
}
