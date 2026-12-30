import type { Attendance, Leave } from '@/features/management/types'
import { dayKey, shiftDay } from '@/utils/date'

export interface StaffPerson { key: string; id: string; name: string; phone: string; email: string; branchId: string; branchName: string; role: string; isRider: boolean; active: boolean; riderAvailability: 'available' | 'off_duty' | 'unknown'; capacity: number }
export interface LeaveEvent { status: Leave['status']; reason: string; actor: string; at: string }
export interface StaffLeave extends Leave { branchId: string; leaveType: string; submittedAt: string; events: LeaveEvent[] }
export interface StaffAttendance extends Attendance { branchId: string; source?: 'punch' | 'manual'; version?: number }
export interface StaffState { attendance: StaffAttendance[]; leaves: StaffLeave[] }

export function validDay(value: string) { return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(new Date(`${value}T12:00:00+05:30`).getTime()) && dayKey(new Date(`${value}T12:00:00+05:30`)) === value }
export function daysBetween(from: string, to: string) { return Math.round((new Date(`${to}T12:00:00+05:30`).getTime() - new Date(`${from}T12:00:00+05:30`).getTime()) / 86400000) + 1 }
export function monthRange(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { from: dayKey(), to: dayKey() }
  const from = `${month}-01`, date = new Date(`${from}T12:00:00+05:30`)
  date.setUTCMonth(date.getUTCMonth() + 1)
  return { from, to: shiftDay(dayKey(date), -1) }
}
export function approvedLeave(leaves: StaffLeave[], staffId: string, date: string, branchId?: string) { return leaves.find(row => row.staffId === staffId && (!branchId || row.branchId === branchId) && row.status === 'Approved' && row.from <= date && row.to >= date) }
