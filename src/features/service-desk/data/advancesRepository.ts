import { getSupabaseClient } from '@/lib/supabase/client'

export type AdvanceStatus = 'pending' | 'approved' | 'rejected' | 'disbursed' | 'settled'
export interface AdvanceRow {
  id: string; staff_id: string; branch_id: string; created_at: string; updated_at: string
  requested_amount_paise: number; approved_amount_paise: number | null; repayment_months: number
  reason: string; status: AdvanceStatus; decision_reason: string | null; reviewed_at: string | null
  disbursed_at: string | null; disbursement_reference: string | null
  disbursement_method: 'cash' | 'online' | null; disbursement_date: string | null
  disbursement_amount_paise: number | null
}
export interface RepaymentRow {
  id: string; advance_id: string; amount_paise: number; repaid_at: string
  method: 'payroll' | 'cash' | 'bank_transfer' | 'reversal'; reference: string | null
  salary_statement_id: string | null; reverses_repayment_id: string | null
}
export interface AdvancePerson { id: string; full_name: string; phone_e164: string | null }
export interface AdvanceWorkspace { advances: AdvanceRow[]; repayments: RepaymentRow[]; people: AdvancePerson[] }

export const advanceRupees = (value: number | null | undefined) => (value ?? 0) / 100
export const advancePaise = (value: number) => Math.round(value * 100)
export function advanceBalance(advance: AdvanceRow, repayments: RepaymentRow[]) {
  return Math.max(0, (advance.approved_amount_paise ?? 0) - repayments.filter(row => row.advance_id === advance.id).reduce((sum, row) => sum + (row.method === 'reversal' ? -row.amount_paise : row.amount_paise), 0))
}

export async function readAdvanceWorkspace(branchId: string): Promise<AdvanceWorkspace> {
  const client = getSupabaseClient()
  let advancesQuery = client.from('salary_advances').select('id,staff_id,branch_id,created_at,updated_at,requested_amount_paise,approved_amount_paise,repayment_months,reason,status,decision_reason,reviewed_at,disbursed_at,disbursement_reference,disbursement_method,disbursement_date,disbursement_amount_paise').order('created_at', { ascending: false })
  let repaymentsQuery = client.from('salary_advance_repayments').select('id,advance_id,amount_paise,repaid_at,method,reference,salary_statement_id,reverses_repayment_id').order('repaid_at', { ascending: false })
  if (branchId !== 'all') { advancesQuery = advancesQuery.eq('branch_id', branchId); repaymentsQuery = repaymentsQuery.eq('branch_id', branchId) }
  const [advancesResult, repaymentsResult] = await Promise.all([advancesQuery, repaymentsQuery])
  if (advancesResult.error) throw new Error(advancesResult.error.message)
  if (repaymentsResult.error) throw new Error(repaymentsResult.error.message)
  const advances = (advancesResult.data ?? []) as AdvanceRow[]
  const ids = [...new Set(advances.map(row => row.staff_id))]
  const peopleResult = ids.length ? await client.from('profiles').select('id,full_name,phone_e164').in('id', ids) : null
  if (peopleResult?.error) throw new Error(peopleResult.error.message)
  return { advances, repayments: (repaymentsResult.data ?? []) as RepaymentRow[], people: (peopleResult?.data ?? []) as AdvancePerson[] }
}

const pendingRequests = new Map<string, string>()
async function callAdvanceRpc(name: 'review_salary_advance' | 'record_salary_advance_repayment', request: Record<string, string | number | null>) {
  const key = `${name}:${JSON.stringify(request)}`
  let requestId = pendingRequests.get(key)
  if (!requestId) { requestId = crypto.randomUUID(); pendingRequests.set(key, requestId) }
  const { error } = await getSupabaseClient().rpc(name, { p_request: request, p_request_id: requestId })
  if (error) throw new Error(error.message)
  pendingRequests.delete(key)
}
export async function reviewAdvance(row: AdvanceRow, action: 'approve' | 'reject' | 'disburse', reason: string, approvedAmountPaise?: number, disbursement?: { method: 'cash' | 'online'; date: string; amountPaise: number }) {
  await callAdvanceRpc('review_salary_advance', {
    advance_id: row.id, action, reason, expected_updated_at: row.updated_at,
    approved_amount_paise: approvedAmountPaise ?? null,
    disbursement_method: disbursement?.method ?? null,
    disbursement_date: disbursement?.date ?? null,
    disbursement_amount_paise: disbursement?.amountPaise ?? null,
    disbursement_reference: action === 'disburse' ? `ADV-${row.id}` : null,
  })
}
export async function recordAdvanceRepayment(row: AdvanceRow, amountPaise: number, method: 'cash' | 'bank_transfer', reference: string, reason: string) {
  await callAdvanceRpc('record_salary_advance_repayment', {
    advance_id: row.id, action: 'record', amount_paise: amountPaise, method, reference, reason,
    repayment_id: null, expected_updated_at: row.updated_at,
  })
}
