import { useCallback, useEffect, useState } from 'react'
import { getSupabaseClient } from '@/lib/supabase/client'
import { registerAdminRefresh } from '@/features/admin/context/adminRefreshRegistry'

export interface SalaryRecord {
  id: string; staff_id: string; branch_id: string; pay_month: string; period_start: string; period_end: string; payment_date: string | null; updated_at: string
  base_pay_paise: number; incentives_paise: number; attendance_bonus_paise: number
  allowance_paise: number; pf_deduction_paise: number; manual_deduction_paise: number
  advance_deduction_paise: number; absence_deduction_paise: number; net_pay_paise: number
  delivered_order_count: number; status: 'draft' | 'published' | 'paid'
  credited_at: string | null; payment_reference: string | null
}
export interface SalaryRider {
  id: string; profile_id: string; branch_id: string; name: string
  role_code: string; status: string; salary: number | null
}
export const rupees = (paise: number | null | undefined) => (paise ?? 0) / 100
export const paise = (rupees: number) => Math.round(rupees * 100)

export function useSalaryWorkspace() {
  const [state, setState] = useState<{ riders: SalaryRider[]; statements: SalaryRecord[]; loading: boolean; error: string }>({ riders: [], statements: [], loading: true, error: '' })
  const load = useCallback(async () => {
    const client = getSupabaseClient()
    const [directory, salaries] = await Promise.all([
      client.rpc('admin_staff_directory'),
      client.from('salary_statements').select('id,staff_id,branch_id,pay_month,period_start,period_end,payment_date,updated_at,base_pay_paise,incentives_paise,attendance_bonus_paise,allowance_paise,pf_deduction_paise,manual_deduction_paise,advance_deduction_paise,absence_deduction_paise,net_pay_paise,delivered_order_count,status,credited_at,payment_reference').order('period_start', { ascending: false }),
    ])
    if (directory.error || salaries.error) throw directory.error ?? salaries.error
    setState({ riders: (directory.data as SalaryRider[]).filter(item => item.role_code === 'rider' && !!item.profile_id && !!item.branch_id && item.status === 'Active'), statements: salaries.data as SalaryRecord[], loading: false, error: '' })
  }, [])
  useEffect(() => {
    let active = true
    void load().catch(error => { if (active) setState(previous => ({ ...previous, loading: false, error: error instanceof Error ? error.message : 'Unable to load salary records.' })) })
    const unregister = registerAdminRefresh(async () => {
      try { await load(); return true }
      catch (error) { if (active) setState(previous => ({ ...previous, loading: false, error: error instanceof Error ? error.message : 'Unable to load salary records.' })); return false }
    })
    const client = getSupabaseClient()
    const channel = client.channel('admin-salary-live').on('postgres_changes', { event: '*', schema: 'public', table: 'salary_statements' }, () => { void load().catch(() => {}) }).subscribe()
    return () => { active = false; unregister(); void client.removeChannel(channel) }
  }, [load])
  return { ...state, reload: load }
}

export async function saveSalaryDraft(request: Record<string, string | number | null>) {
  const { error } = await getSupabaseClient().rpc('save_admin_salary_period', { p_request: request })
  if (error?.code === '23P01') throw new Error('This rider already has a salary covering some of these dates.')
  if (error) throw new Error(error.message)
}
export async function publishSalary(record: SalaryRecord) {
  const { error } = await getSupabaseClient().rpc('publish_admin_salary_period', { p_request: {
    salary_statement_id: record.id, expected_updated_at: record.updated_at,
  } })
  if (error) throw new Error(error.message)
}
export async function markSalaryPaid(record: SalaryRecord, method: 'cash' | 'online', paymentDate: string, amountPaise: number) {
  const { error } = await getSupabaseClient().rpc('record_admin_salary_payment', { p_request: {
    salary_statement_id: record.id, method, payment_date: paymentDate, amount_paise: amountPaise, expected_updated_at: record.updated_at,
  } })
  if (error?.code === '23505' || error?.message.includes('salary_already_paid')) throw new Error('This salary has already been paid. Refresh to see the payment.')
  if (error) throw new Error(error.message)
}
