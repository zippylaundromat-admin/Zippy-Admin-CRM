import { getSupabaseClient } from '@/lib/supabase/client'
import type { AdminCompanyHoliday, AdminLeaveEntitlement, AdminLeaveRequest } from './leaveRepository'
import type { SalaryRider } from './salaryRepository'
import { leaveDaysExcludingHolidays } from './leaveDays'

export interface ManagedHoliday extends AdminCompanyHoliday { updated_at: string }
export interface LeavePolicyWorkspace {
  entitlements: AdminLeaveEntitlement[]
  approved: Pick<AdminLeaveRequest, 'staff_id' | 'branch_id' | 'leave_type' | 'starts_on' | 'ends_on' | 'requested_days'>[]
  holidays: ManagedHoliday[]
}

export async function readLeavePolicyRiders(): Promise<SalaryRider[]> {
  return (await readLeaveDirectoryRiders()).filter(row => row.status === 'Active')
}

export async function readLeaveDirectoryRiders(): Promise<SalaryRider[]> {
  const { data, error } = await getSupabaseClient().rpc('admin_staff_directory')
  if (error) throw new Error(error.message)
  return ((data ?? []) as SalaryRider[]).filter(row => row.role_code === 'rider' && !!row.profile_id && !!row.branch_id)
}

export async function readLeavePolicyWorkspace(year: number, branchId: string): Promise<LeavePolicyWorkspace> {
  const client = getSupabaseClient()
  const first = `${year}-01-01`, last = `${year}-12-31`
  let entitlements = client.from('leave_entitlements').select('staff_id,branch_id,leave_type,year,allowance_days,carry_forward_days,adjustment_days').eq('year', year)
  let approved = client.from('leave_requests').select('staff_id,branch_id,leave_type,starts_on,ends_on,requested_days').eq('status', 'approved').eq('pay_treatment', 'paid').lte('starts_on', last).gte('ends_on', first)
  let holidays = client.from('company_holidays').select('id,branch_id,holiday_date,name,is_paid,updated_at').gte('holiday_date', first).lte('holiday_date', last).order('holiday_date')
  if (branchId !== 'all') {
    entitlements = entitlements.eq('branch_id', branchId)
    approved = approved.eq('branch_id', branchId)
    holidays = holidays.or(`branch_id.is.null,branch_id.eq.${branchId}`)
  }
  const [limitsResult, approvedResult, holidayResult] = await Promise.all([entitlements, approved, holidays])
  if (limitsResult.error) throw new Error(limitsResult.error.message)
  if (approvedResult.error) throw new Error(approvedResult.error.message)
  if (holidayResult.error) throw new Error(holidayResult.error.message)
  return {
    entitlements: (limitsResult.data ?? []) as AdminLeaveEntitlement[],
    approved: (approvedResult.data ?? []) as LeavePolicyWorkspace['approved'],
    holidays: (holidayResult.data ?? []) as ManagedHoliday[],
  }
}

export async function saveRiderLeaveLimits(input: { staffId: string; branchId: string; year: number; casual: number; sick: number; paidOff: number }) {
  const { error } = await getSupabaseClient().rpc('save_rider_leave_limits', { p_request: {
    staff_id: input.staffId, branch_id: input.branchId, year: input.year,
    casual: input.casual, sick: input.sick, paid_off: input.paidOff,
  } })
  if (error) throw new Error(error.message)
}

export async function manageCompanyHoliday(input: { action: 'create' | 'update' | 'delete'; row?: ManagedHoliday; branchId?: string | null; date?: string; name?: string; paid?: boolean }) {
  const { error } = await getSupabaseClient().rpc('manage_company_holiday', { p_request: {
    action: input.action,
    ...(input.row ? { id: input.row.id, expected_updated_at: input.row.updated_at } : {}),
    ...(input.action !== 'delete' ? { branch_id: input.branchId ?? null, holiday_date: input.date, name: input.name, is_paid: input.paid } : {}),
  } })
  if (error) throw new Error(error.message)
}

export function approvedPaidDays(workspace: LeavePolicyWorkspace, staffId: string, type: string, year: number) {
  const first = `${year}-01-01`, last = `${year}-12-31`
  return workspace.approved.filter(row => row.staff_id === staffId && row.leave_type === type).reduce((sum, row) => {
    return sum + leaveDaysExcludingHolidays(row.starts_on, row.ends_on, row.requested_days, row.branch_id, workspace.holidays, first, last)
  }, 0)
}
