import { useSyncExternalStore } from 'react'
import type { Attendance, Leave } from '@/features/management/types'
import { dayKey, shiftDay } from '@/utils/date'

export interface StaffPerson { id: string; name: string; phone: string; email: string; branchId: string; role: string; isRider: boolean; active: boolean; offDuty: boolean; capacity: number }
export interface LeaveEvent { status: Leave['status']; reason: string; actor: string; at: string }
export interface StaffLeave extends Leave { submittedAt: string; events: LeaveEvent[] }
export interface StaffState { attendance: Attendance[]; leaves: StaffLeave[] }
const manualAttendance = new Set<string>()
export function markManualAttendance(id: string) { manualAttendance.add(id); try { sessionStorage.setItem('zippy.crm.manual.attendance', JSON.stringify([...manualAttendance])) } catch { /* Keep the in-memory evidence source. */ } }
export function isManualAttendance(id: string) { if (manualAttendance.has(id)) return true; try { return (JSON.parse(sessionStorage.getItem('zippy.crm.manual.attendance') ?? '[]') as string[]).includes(id) } catch { return false } }
let shared: StaffState | undefined
let revision = 0
const listeners = new Set<() => void>()
export function useStaffRevision() { return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener) } }, () => revision) }
export function sharedStaffState() { if (shared) return shared; try { const value = JSON.parse(sessionStorage.getItem('zippy.crm.staff.screen.v1') ?? 'null') as StaffState | null; if (value && Array.isArray(value.attendance) && Array.isArray(value.leaves)) return value } catch { /* Use seed records. */ } return undefined }
const storageKey = 'zippy.crm.staff.screen.v1'
export function validDay(value: string) { return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(new Date(`${value}T12:00:00+05:30`).getTime()) && dayKey(new Date(`${value}T12:00:00+05:30`)) === value }
export function daysBetween(from: string, to: string) { return Math.round((new Date(`${to}T12:00:00+05:30`).getTime() - new Date(`${from}T12:00:00+05:30`).getTime()) / 86400000) + 1 }
export function monthRange(month: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return { from: dayKey(), to: dayKey() }
  const from = `${month}-01`, date = new Date(`${from}T12:00:00+05:30`)
  date.setUTCMonth(date.getUTCMonth() + 1)
  return { from, to: shiftDay(dayKey(date), -1) }
}
export function approvedLeave(leaves: StaffLeave[], staffId: string, date: string) { return leaves.find(row => row.staffId === staffId && row.status === 'Approved' && row.from <= date && row.to >= date) }
export function loadStaffState(people: StaffPerson[], attendance: Attendance[], leaves: Leave[]): StaffState {
  const today = dayKey()
  const state: StaffState = { attendance: [...attendance], leaves: leaves.map(row => ({ ...row, submittedAt: `${today}T09:00:00+05:30`, events: [{ status: row.status, reason: row.reason, actor: 'Branch desk', at: `${today}T09:00:00+05:30` }] })) }
  for (const [index, person] of people.entries()) {
    for (let offset = 1; offset <= 5; offset++) {
      const date = shiftDay(today, -offset)
      if (!state.attendance.some(row => row.staffId === person.id && row.date === date) && person.active) state.attendance.push({ id: `STAFF-AT-${person.id}-${date}`, staffId: person.id, date, status: (index + offset) % 7 === 0 ? 'Absent' : 'Present', clockIn: (index + offset) % 7 === 0 ? '' : '09:00', clockOut: (index + offset) % 7 === 0 ? '' : '18:00' })
    }
    const from = shiftDay(today, -12 - index), to = shiftDay(from, 1), status = index % 3 === 1 ? 'Rejected' as const : 'Approved' as const
    const reason = status === 'Approved' ? 'Personal appointment.' : 'Requested dates overlap the branch roster.'
    state.leaves.push({ id: `STAFF-HISTORY-${person.id}`, staffId: person.id, from, to, type: 'Paid', reason: 'Personal leave request.', status, submittedAt: `${shiftDay(from, -3)}T10:00:00+05:30`, events: [{ status: 'Pending', reason: 'Personal leave request.', actor: person.name, at: `${shiftDay(from, -3)}T10:00:00+05:30` }, { status, reason, actor: 'Branch manager', at: `${shiftDay(from, -2)}T14:00:00+05:30` }] })
  }
  const rider = people.find(person => person.isRider && person.active && !person.offDuty)
  if (rider) state.leaves.push({ id: `STAFF-RIDER-${rider.id}`, staffId: rider.id, from: today, to: shiftDay(today, 1), type: 'Paid', reason: 'Family commitment.', status: 'Approved', submittedAt: `${shiftDay(today, -2)}T10:00:00+05:30`, events: [{ status: 'Approved', reason: 'Cover arranged with the branch team.', actor: 'Branch manager', at: `${shiftDay(today, -1)}T14:00:00+05:30` }] })
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null') as StaffState | null
    if (saved && Array.isArray(saved.attendance) && Array.isArray(saved.leaves)) {
      const validAttendance = saved.attendance.filter(row => typeof row.id === 'string' && typeof row.staffId === 'string' && validDay(row.date) && ['Present', 'Absent', 'Half day', 'Leave'].includes(row.status))
      const validLeaves = saved.leaves.filter(row => typeof row.id === 'string' && typeof row.staffId === 'string' && validDay(row.from) && validDay(row.to) && typeof row.reason === 'string' && typeof row.submittedAt === 'string' && ['Paid', 'Unpaid'].includes(row.type) && row.from <= row.to && daysBetween(row.from, row.to) <= 31 && Array.isArray(row.events) && row.events.every(event => event && typeof event.reason === 'string' && typeof event.actor === 'string' && Number.isFinite(new Date(event.at).getTime())) && ['Pending', 'Approved', 'Rejected', 'Cancelled'].includes(row.status))
      state.attendance = [...validAttendance, ...state.attendance.filter(row => !validAttendance.some(item => item.staffId === row.staffId && item.date === row.date))]
      state.leaves = [...validLeaves, ...state.leaves.filter(row => !validLeaves.some(item => item.id === row.id))]
    }
  } catch { /* Static screen remains usable without browser storage. */ }
  return state
}
export function persistStaffState(state: StaffState) { shared = state; revision += 1; listeners.forEach(listener => listener()); try { sessionStorage.setItem(storageKey, JSON.stringify(state)) } catch { /* Keep the in-memory state when storage is unavailable. */ } }
