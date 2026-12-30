import { getSupabaseClient } from '@/lib/supabase/client'

export type FinanceKind = 'income' | 'expense'
export type LiveFinanceEntry = {
  id: string; branch_id: string; title: string; category: string; amount_paise: number
  expense_date: string; payee_name: string; description: string | null
  status: 'draft' | 'pending' | 'approved' | 'rejected' | 'paid'
  requested_by: string; reviewed_by: string | null; reviewed_at: string | null
  decision_reason: string | null; paid_at: string | null; payment_method: string | null
  payment_reference: string | null; version: number; created_at: string; updated_at: string
  entry_kind: FinanceKind; entry_source: 'system' | 'crm' | 'admin'; document_number: string | null
  finance_data: Record<string, string | number>
}

export type OrderReceipt = {
  id: string; branch_id: string; order_id: string | null; amount_paise: number
  method: string; verified_at: string | null; created_at: string; external_reference: string | null
}

function fail(error: { message: string } | null) { if (error) throw new Error(error.message) }

export async function loadFinanceEntries(): Promise<LiveFinanceEntry[]> {
  const rows: LiveFinanceEntry[] = []
  for (let start = 0; ; start += 500) {
    const { data, error } = await getSupabaseClient().from('expenses').select('id,branch_id,title,category,amount_paise,expense_date,payee_name,description,status,requested_by,reviewed_by,reviewed_at,decision_reason,paid_at,payment_method,payment_reference,version,created_at,updated_at,entry_kind,entry_source,document_number,finance_data').order('created_at', { ascending: false }).order('id', { ascending: false }).range(start, start + 499)
    fail(error)
    rows.push(...(data ?? []) as LiveFinanceEntry[])
    if (!data || data.length < 500) break
  }
  return rows
}

export async function loadOrderReceipts(): Promise<OrderReceipt[]> {
  const rows: OrderReceipt[] = []
  for (let start = 0; ; start += 500) {
    const { data, error } = await getSupabaseClient().from('payments').select('id,branch_id,order_id,amount_paise,method,verified_at,created_at,external_reference').eq('purpose', 'order').eq('status', 'succeeded').order('created_at', { ascending: false }).order('id', { ascending: false }).range(start, start + 499)
    fail(error)
    rows.push(...(data ?? []) as OrderReceipt[])
    if (!data || data.length < 500) break
  }
  return rows
}

export async function saveFinanceEntry(input: Record<string, unknown>, id: string) {
  const { error } = await getSupabaseClient().rpc('save_finance_entry', { p_request: input, p_request_id: id })
  fail(error)
}

export async function reviewFinanceEntry(entry: LiveFinanceEntry, action: 'approve' | 'reject', reason: string) {
  const { error } = await getSupabaseClient().rpc('update_expense_status', { p_request: { expense_id: entry.id, action, expected_version: entry.version, reason }, p_request_id: crypto.randomUUID() })
  fail(error)
}

export async function markExpensePaid(entry: LiveFinanceEntry, method: string, reference: string, reason: string) {
  const { error } = await getSupabaseClient().rpc('update_expense_status', { p_request: { expense_id: entry.id, action: 'pay', expected_version: entry.version, method, reference, reason }, p_request_id: crypto.randomUUID() })
  fail(error)
}

export async function loadFinanceHistory(id: string): Promise<Array<{ id: string; at: string; actor: string; action: string; before_status: string | null; after_status: string | null }>> {
  const { data, error } = await getSupabaseClient().rpc('finance_entry_history', { p_entry_id: id })
  fail(error)
  return Array.isArray(data) ? data : []
}
