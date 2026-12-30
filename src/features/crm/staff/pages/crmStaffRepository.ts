import { getSupabaseClient } from '@/lib/supabase/client'
import type { Attendance, Leave } from '@/features/management/types'
import type { StaffLeave, StaffPerson, StaffState } from './staffData'

export type CrmLeaveInput = Omit<Leave, 'id' | 'status'> & { branchId: string; leaveType: string }
export type CrmAttendanceInput = Omit<Attendance, 'id'> & { branchId: string }

type DirectoryRow = {
  id: string; name: string; phone: string; email: string; branch_id: string; branch_name: string
  role: string; role_code: string; active: boolean; rider_availability: string | null; rider_capacity: number
}
type AttendanceDbRow = {
  id: string; staff_id: string; branch_id: string; attendance_date: string; day_status: string
  punch_in_at: string | null; punch_out_at: string | null; version: number; source: 'punch' | 'manual'
}
type LeaveDbRow = {
  id: string; staff_id: string; branch_id: string; leave_type: string; starts_on: string; ends_on: string
  requested_days: number; pay_treatment: 'paid' | 'unpaid'; reason: string; status: string
  decision_reason: string | null; created_at: string; updated_at: string; reviewed_at: string | null
  reviewed_by: string | null; cancelled_at: string | null; cancellation_reason: string | null
}
type HolidayDbRow = { branch_id: string | null; holiday_date: string; name: string }

const title = (value: string) => value === 'half_day' ? 'Half day' : value.charAt(0).toUpperCase() + value.slice(1)
const statusValue = (value: Attendance['status']) => value.toLowerCase().replace(' ', '_')
const hhmm = (value: string | null) => value ? new Date(value).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }) : ''

export async function readCrmStaffWorkspace(): Promise<{ people: StaffPerson[]; state: StaffState; holidays: { branchId: string | null; date: string; name: string }[] }> {
  const client = getSupabaseClient()
  const directory = await client.rpc('crm_staff_directory')
  if (directory.error) throw new Error(directory.error.message)
  const directoryRows = (directory.data ?? []) as DirectoryRow[]
  const branchIds = [...new Set(directoryRows.map(row => row.branch_id))]
  const [attendance, leaves, holidays] = branchIds.length ? await Promise.all([
    readAllPages<AttendanceDbRow>(from => client.from('attendance_records').select('id,staff_id,branch_id,attendance_date,day_status,punch_in_at,punch_out_at,version,source').in('branch_id', branchIds).order('attendance_date', { ascending: false }).order('id', { ascending: true }).range(from, from + 499)),
    readAllPages<LeaveDbRow>(from => client.from('leave_requests').select('id,staff_id,branch_id,leave_type,starts_on,ends_on,requested_days,pay_treatment,reason,status,decision_reason,created_at,updated_at,reviewed_at,reviewed_by,cancelled_at,cancellation_reason').in('branch_id', branchIds).order('starts_on', { ascending: false }).order('id', { ascending: true }).range(from, from + 499)),
    readAllPages<HolidayDbRow>(from => client.from('company_holidays').select('branch_id,holiday_date,name').order('holiday_date', { ascending: true }).order('branch_id', { ascending: true }).range(from, from + 499)),
  ]) : [[], [], []] as [AttendanceDbRow[], LeaveDbRow[], HolidayDbRow[]]
  const byBranch = new Map<string, StaffPerson>()
  for (const row of directoryRows) {
    const key = `${row.id}:${row.branch_id}`, rider = row.role_code === 'rider'
    const current = byBranch.get(key)
    if (current) {
      const roles = new Set([...current.role.split(' · '), row.role || (rider ? 'Rider' : 'Branch staff')])
      current.role = [...roles].join(' · ')
      current.active ||= row.active
      if (rider && row.active) {
        current.isRider = true
        current.riderAvailability = row.rider_availability === 'available' || row.rider_availability === 'off_duty' ? row.rider_availability : 'unknown'
        current.capacity = row.rider_capacity ?? 0
      }
      continue
    }
    byBranch.set(key, {
      key, id: row.id, name: row.name, phone: row.phone ?? '', email: row.email ?? '', branchId: row.branch_id,
      branchName: row.branch_name || row.branch_id,
      role: row.role || (rider ? 'Rider' : 'Branch staff'), isRider: rider && row.active,
      active: row.active,
      riderAvailability: !rider || !row.active ? 'unknown' : row.rider_availability === 'available' || row.rider_availability === 'off_duty' ? row.rider_availability : 'unknown',
      capacity: rider && row.active ? row.rider_capacity ?? 0 : 0,
    })
  }
  const people = [...byBranch.values()]
  const personIds = new Set(people.map(person => person.id))
  const attendanceRows = attendance.filter(row => personIds.has(row.staff_id)).map(row => ({
    id: row.id, staffId: row.staff_id, branchId: row.branch_id, date: row.attendance_date, status: title(row.day_status) as Attendance['status'],
    clockIn: hhmm(row.punch_in_at), clockOut: hhmm(row.punch_out_at), version: row.version, source: row.source,
  })) as (StaffState['attendance'][number] & { source: AttendanceDbRow['source'] })[]
  const leaveRows: StaffLeave[] = leaves.filter(row => personIds.has(row.staff_id)).map(row => {
    const status = title(row.status) as Leave['status']
    const events: StaffLeave['events'] = [{ status: 'Pending', reason: row.reason, actor: 'Request submitted', at: row.created_at }]
    if (row.reviewed_at && (status === 'Approved' || status === 'Rejected')) events.push({ status, reason: row.decision_reason ?? '', actor: 'Admin', at: row.reviewed_at })
    if (row.cancelled_at) events.push({ status: 'Cancelled', reason: row.cancellation_reason ?? '', actor: 'Admin', at: row.cancelled_at })
    return { id: row.id, staffId: row.staff_id, branchId: row.branch_id, from: row.starts_on, to: row.ends_on, type: title(row.pay_treatment) as Leave['type'], leaveType: row.leave_type.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase()), reason: row.reason, status, submittedAt: row.created_at, events }
  })
  return { people, state: { attendance: attendanceRows, leaves: leaveRows }, holidays: holidays.map(row => ({ branchId: row.branch_id, date: row.holiday_date, name: row.name })) }
}

async function readAllPages<T>(query: (from: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += 500) {
    const result = await query(from)
    if (result.error) throw new Error(result.error.message)
    const page = (result.data ?? []) as T[]
    rows.push(...page)
    if (page.length < 500) return rows
  }
}

export function subscribeCrmStaff(onChange: () => void) {
  const client = getSupabaseClient()
  const channel = client.channel('crm-staff-workspace-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'role_assignments' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'staff_terms' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'attendance_records' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'leave_requests' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'company_holidays' }, onChange)
    .subscribe()
  return () => { void client.removeChannel(channel) }
}

export async function recordCrmAttendance(input: CrmAttendanceInput, reason: string, expectedVersion: number | null) {
  const stamp = (time: string) => time ? new Date(`${input.date}T${time}:00+05:30`).toISOString() : null
  const { error } = await getSupabaseClient().rpc('record_attendance_day', {
    p_request: {
      staff_id: input.staffId, branch_id: input.branchId, attendance_date: input.date, day_status: statusValue(input.status),
      punch_in_at: ['Present', 'Half day'].includes(input.status) ? stamp(input.clockIn) : null,
      punch_out_at: ['Present', 'Half day'].includes(input.status) ? stamp(input.clockOut) : null,
      reason: reason.trim() || 'CRM attendance record', expected_version: expectedVersion,
    },
    p_request_id: crypto.randomUUID(),
  })
  if (error) throw new Error(error.message)
}

export async function createCrmLeave(input: CrmLeaveInput) {
  const leaveType = input.leaveType
  if (!['casual', 'sick', 'paid_off'].includes(leaveType)) throw new Error('Choose a configured leave type.')
  const requestedDays = Math.round((Date.parse(`${input.to}T12:00:00+05:30`) - Date.parse(`${input.from}T12:00:00+05:30`)) / 86400000) + 1
  const { error } = await getSupabaseClient().from('leave_requests').insert({
    staff_id: input.staffId, branch_id: input.branchId, leave_type: leaveType,
    starts_on: input.from, ends_on: input.to, requested_days: requestedDays,
    pay_treatment: input.type.toLowerCase(), reason: input.reason.trim(),
  })
  if (error) throw new Error(error.message)
}
