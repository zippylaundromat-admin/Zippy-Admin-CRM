import type { AdminState } from '@/types/admin'
import type { ManagementState, RecordRow } from './types'
import { number, text } from './types'
import { dayKey, shiftDay } from '@/utils/date'
import { roundMoney } from '@/features/orders/utils/orderPricing'
export const policyModules = ['staff', 'inventory', 'expenses', 'offers', 'franchise', 'reports', 'permissions', 'audit', 'settings', 'service-desk', 'staff-accounts']
export function offerStatus(row: RecordRow) { return text(row, 'status') !== 'Active' ? 'Inactive' : text(row, 'ends') < dayKey() ? 'Expired' : text(row, 'starts') > dayKey() ? 'Scheduled' : number(row, 'used') >= number(row, 'limit') ? 'Exhausted' : 'Active' }
export function offerDiscount(row: RecordRow, subtotal: number, branchId: string) {
  if (offerStatus(row) !== 'Active') return { error: 'This offer is not currently active or has reached its use limit.', discount: 0 }
  if (text(row, 'branchId') !== 'all' && text(row, 'branchId') !== branchId) return { error: 'This offer belongs to a different branch.', discount: 0 }
  if (!Number.isFinite(subtotal) || subtotal < number(row, 'minimum')) return { error: 'The subtotal does not meet this offer’s minimum.', discount: 0 }
  return { error: null, discount: roundMoney(Math.min(subtotal, number(row, 'cap'), text(row, 'kind') === 'Percentage' ? subtotal * number(row, 'value') / 100 : number(row, 'value'))) }
}
export function monthDays(month: string) { return new Date(`${month}-01T12:00:00+05:30`).getUTCMonth() === 11 ? 31 : new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate() }
export function leaveDeduction(state: ManagementState, staffId: string, month: string, salary: number) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return 0
  const days = monthDays(month), missed = new Map<string, number>()
  for (const row of state.attendance.filter((item) => item.staffId === staffId && item.date.startsWith(month))) missed.set(row.date, row.status === 'Absent' ? 1 : row.status === 'Half day' ? 0.5 : 0)
  for (const row of state.leaves.filter((item) => item.staffId === staffId && item.status === 'Approved' && item.type === 'Unpaid')) for (let date = row.from; date <= row.to; date = shiftDay(date, 1)) if (date.startsWith(month)) missed.set(date, 1)
  return roundMoney(salary / days * [...missed.values()].reduce((sum, value) => sum + value, 0))
}
export function royaltyBase(admin: AdminState, branchId: string, month: string) {
  const receipts = admin.payments.filter((row) => row.branchId === branchId && row.status === 'Succeeded' && row.purpose === 'Order' && dayKey(new Date(row.createdAt)).startsWith(month)).reduce((sum, row) => sum + row.amount, 0)
  const refunds = admin.refunds.filter((row) => row.branchId === branchId && dayKey(new Date(row.createdAt)).startsWith(month)).reduce((sum, row) => sum + row.amount, 0)
  return roundMoney(Math.max(0, receipts - refunds))
}
