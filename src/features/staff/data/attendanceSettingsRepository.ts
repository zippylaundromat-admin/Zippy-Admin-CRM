import { getSupabaseClient } from '@/lib/supabase/client'
import type { AdminBranch } from '@/types/admin'

export interface AttendanceBranch {
  id: string
  name: string
  city: string | null
  latitude: number | null
  longitude: number | null
}

export interface AttendanceRider {
  id: string
  name: string
  branch_id: string
  branch: string
}

export interface AttendanceSettingsSnapshot {
  settings: Record<string, unknown>
  branches: AttendanceBranch[]
  riders: AttendanceRider[]
  activeRiderIds: string[]
}

async function call(request: Record<string, unknown>) {
  const { data, error } = await getSupabaseClient().rpc('admin_attendance_settings', { p_request: request })
  if (error) throw new Error(error.message)
  if (!data || typeof data !== 'object') throw new Error('Attendance settings response was invalid.')
  return data as AttendanceSettingsSnapshot
}

export async function loadAttendanceSettings(
  staffBranches: AdminBranch[],
  selectedBranchId: string,
): Promise<AttendanceSettingsSnapshot> {
  const snapshot = await call({ action: 'read' })
  const branchNames = new Map(staffBranches.map(branch => [branch.id, branch.name]))
  const activeRiderIds = new Set((snapshot.riders ?? []).map(rider => rider.id))
  const riders = (snapshot.riders ?? [])
    .filter(rider => selectedBranchId === 'all' || rider.branch_id === selectedBranchId)
    .map(rider => ({ ...rider, branch: branchNames.get(rider.branch_id) ?? rider.branch ?? '—' }))
  return { ...snapshot, riders, activeRiderIds: [...activeRiderIds] }
}

export function saveAttendanceSettings(input: {
  locationMode: 'anywhere' | 'branch-range'
  branchRadiusMeters: Record<string, number>
  riderWorkingHours: Record<string, number>
  autoPunchOut: boolean
}) {
  return call({
    action: 'save',
    location_mode: input.locationMode,
    branch_radius_m: input.branchRadiusMeters,
    rider_working_hours: input.riderWorkingHours,
    auto_punch_out: String(input.autoPunchOut),
  })
}
