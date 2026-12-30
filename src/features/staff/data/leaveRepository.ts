import { getSupabaseClient } from '@/lib/supabase/client'

export interface AdminLeaveRequest {
  id: string
  staff_id: string
  branch_id: string
  leave_type: string
  starts_on: string
  ends_on: string
  requested_days: number
  pay_treatment: 'paid' | 'unpaid'
  reason: string
  status: 'pending' | 'approved' | 'rejected' | 'cancelled'
  decision_reason: string | null
  updated_at: string
}
export interface AdminLeaveEntitlement {
  staff_id: string
  branch_id: string
  leave_type: string
  year: number
  allowance_days: number
  carry_forward_days: number
  adjustment_days: number
}
export interface AdminCompanyHoliday {
  id: string
  branch_id: string | null
  holiday_date: string
  name: string
  is_paid: boolean
}
export interface AdminLeaveWorkspace {
  requests: AdminLeaveRequest[]
  entitlements: AdminLeaveEntitlement[]
  holidays: AdminCompanyHoliday[]
}

export async function readAdminLeaveWorkspace(branchId: string): Promise<AdminLeaveWorkspace> {
  const client = getSupabaseClient()
  let requests = client.from('leave_requests').select('id,staff_id,branch_id,leave_type,starts_on,ends_on,requested_days,pay_treatment,reason,status,decision_reason,updated_at').order('starts_on', { ascending: false })
  let entitlements = client.from('leave_entitlements').select('staff_id,branch_id,leave_type,year,allowance_days,carry_forward_days,adjustment_days').order('year', { ascending: false })
  let holidays = client.from('company_holidays').select('id,branch_id,holiday_date,name,is_paid').order('holiday_date')
  if (branchId !== 'all') {
    requests = requests.eq('branch_id', branchId)
    entitlements = entitlements.eq('branch_id', branchId)
    holidays = holidays.or(`branch_id.is.null,branch_id.eq.${branchId}`)
  }
  const [requestResult, entitlementResult, holidayResult] = await Promise.all([requests, entitlements, holidays])
  if (requestResult.error) throw new Error(requestResult.error.message)
  if (entitlementResult.error) throw new Error(entitlementResult.error.message)
  if (holidayResult.error) throw new Error(holidayResult.error.message)
  return {
    requests: (requestResult.data ?? []) as AdminLeaveRequest[],
    entitlements: (entitlementResult.data ?? []) as AdminLeaveEntitlement[],
    holidays: (holidayResult.data ?? []) as AdminCompanyHoliday[],
  }
}

export async function reviewAdminLeave(row: AdminLeaveRequest, action: 'approve' | 'reject' | 'cancel', reason: string, payTreatment?: 'paid' | 'unpaid') {
  if (reason.trim().length < 3) throw new Error('Enter a reason of at least 3 characters.')
  const { error } = await getSupabaseClient().rpc('review_leave_request', {
    p_request: {
      leave_request_id: row.id,
      action,
      reason: reason.trim() || null,
      ...(action === 'approve' ? { pay_treatment: payTreatment } : {}),
      expected_updated_at: row.updated_at,
    },
    p_request_id: crypto.randomUUID(),
  })
  if (error) throw new Error(error.message)
}

export function subscribeAdminLeave(onChange: () => void) {
  const client = getSupabaseClient()
  const channel = client.channel('admin-leave-management')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'leave_requests' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'leave_entitlements' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'company_holidays' }, onChange)
    .subscribe()
  return () => { void client.removeChannel(channel) }
}
