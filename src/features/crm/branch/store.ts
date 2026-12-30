import { bookingOrigin } from '@/features/orders/data/ordersRepository'
import { useSyncExternalStore } from 'react'
import type { AdminOrder, OrderLine } from '@/types/admin'
import { dayKey, shiftDay } from '@/utils/date'
export interface BranchEvent { at: string; actor: string; detail: string }
export interface Assessment { lines: OrderLine[]; booked: OrderLine[]; estimate: number; extra: number; discount: number; reason: string; discrepancy: string; at: string; actor: string; total: number }
export interface OrderWorkflow { source: string; partner: string; promise: string; booking?: { date: string; time: string }; history: BranchEvent[]; assessment?: Assessment }
export interface SupportIssue { id: string; branchId: string; orderId: string; customer: string; category: string; detail: string; ownerId: string; status: 'Open' | 'In progress' | 'Resolved' | 'Escalated'; replies: { body: string; at: string; actor: string }[]; events: BranchEvent[] }
export interface Settlement { id: string; branchId: string; riderId: string; date: string; expected: number; received: number; reason: string; receiver: string; at: string; receiptIds: string[] }
export interface CollectionReview { expected: number; reported: number; cash: number; online: number; wallet: number; pending: number; reason: string; at: string; actor: string }
interface BranchState { orders: Record<string, OrderWorkflow>; issues: SupportIssue[]; settlements: Settlement[]; reviews: Record<string, CollectionReview> }
let state: BranchState = { orders: {}, issues: [], settlements: [], reviews: {} }
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export function useBranchWorkflows() { return useSyncExternalStore(subscribe, () => state) }
export function resetBranchWorkflows() { state = { orders: {}, issues: [], settlements: [], reviews: {} }; listeners.forEach(listener => listener()) }
export function branchSnapshot() { return state }
export function updateBranch(patch: Partial<BranchState>) { state = { ...state, ...patch }; listeners.forEach(listener => listener()) }
export function orderWorkflow(order: AdminOrder): OrderWorkflow {
  if (order.backendId) return { ...bookingOrigin(order), promise: order.dueDate, history: [] }
  const saved = state.orders[order.id]
  if (saved) return saved
  const seed = /^ZP-\d{4}$/.test(order.id) ? Number(order.id.slice(3)) : -1
  const source = seed < 0 ? 'Counter' : ['Customer App', 'Partner App', 'Counter'][seed % 3]!
  return { source, partner: source === 'Partner App' ? 'Branch partner · sample' : '', promise: `${order.dueDate}T18:00`, history: [] }
}
export function saveOrderWorkflow(id: string, value: OrderWorkflow) { updateBranch({ orders: { ...state.orders, [id]: value } }) }
export const branchSlots = [{ id: '09:00', label: '09:00–12:00', end: '12:00', capacity: 12 }, { id: '12:00', label: '12:00–16:00', end: '16:00', capacity: 10 }, { id: '16:00', label: '16:00–19:00', end: '19:00', capacity: 8 }]
export function closureReason(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'Choose a date.'
  const day = new Date(`${date}T12:00:00+05:30`)
  if (!Number.isFinite(day.getTime()) || dayKey(day) !== date) return 'Choose a valid date.'
  if (day.getDay() === 0) return 'Branch closed on Sundays.'
  if (date.slice(5) === '12-25') return 'Branch holiday · 25 December.'
  return ''
}
export function nextWorkingDate() { let date = shiftDay(dayKey(), 1); while (closureReason(date)) date = shiftDay(date, 1); return date }
