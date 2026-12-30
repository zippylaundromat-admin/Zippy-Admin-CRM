import type { Refund } from '@/types/admin'
import type { CrmFinancePayment } from '@/features/crm/payments/data/useCrmFinance'
import { roundMoney } from '@/features/orders/utils/orderPricing'

export function branchCollections(payments: CrmFinancePayment[], refunds: Refund[], branchId: string): number {
  const since = Date.now() - 30 * 24 * 60 * 60 * 1000
  const received = payments.filter(row => row.branchId === branchId && row.status === 'Succeeded' && row.method !== 'Wallet' && Date.parse(row.createdAt) >= since)
    .reduce((total, row) => total + row.amount, 0)
  const returned = refunds.filter(row => row.branchId === branchId && row.destination === 'Original method' && Date.parse(row.createdAt) >= since)
    .reduce((total, row) => total + row.amount, 0)
  return roundMoney(received - returned)
}
