import type { AdminState } from '@/types/admin'
import { dayKey } from '@/utils/date'
import { roundMoney } from '@/features/orders/utils/orderPricing'
export function netCollections(
  state: AdminState,
  branchId: string,
  day?: string,
  fromDay?: string,
) {
  const payments = state.payments
    .filter(
      (row) =>
        row.status === 'Succeeded' &&
        row.method !== 'Wallet' &&
        (branchId === 'all' || row.branchId === branchId) &&
        (!day || dayKey(new Date(row.createdAt)) === day) &&
        (!fromDay || dayKey(new Date(row.createdAt)) >= fromDay),
    )
    .reduce((sum, row) => sum + row.amount, 0)
  const refunds = state.refunds
    .filter(
      (row) =>
        row.destination === 'Original method' &&
        (branchId === 'all' || row.branchId === branchId) &&
        (!day || dayKey(new Date(row.createdAt)) === day) &&
        (!fromDay || dayKey(new Date(row.createdAt)) >= fromDay),
    )
    .reduce((sum, row) => sum + row.amount, 0)
  return roundMoney(payments - refunds)
}
export function refundRemaining(state: AdminState, paymentId: string) {
  const payment = state.payments.find((row) => row.id === paymentId)
  if (!payment || payment.status !== 'Succeeded' || payment.purpose !== 'Order')
    return 0
  return roundMoney(
    Math.max(
      0,
      payment.amount -
        state.refunds
          .filter((row) => row.paymentId === paymentId)
          .reduce((sum, row) => sum + row.amount, 0),
    ),
  )
}
