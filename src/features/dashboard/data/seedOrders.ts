import type {
  AdminOrderCore as AdminOrder,
  AdminOrderStatus,
} from '@/types/admin'
import { dayKey, shiftDay } from '@/utils/date'
import { seedCustomers } from '@/features/customers/data/seedCustomers'
import { seedCatalogue } from '@/features/catalogue/data/seedCatalogue'
export function createSeedOrders(): AdminOrder[] {
  const today = dayKey()
  const statuses: AdminOrderStatus[] = [
    'Pending',
    'In progress',
    'Ready',
    'Out for delivery',
    'Delivered',
    'Pending',
    'Ready',
    'In progress',
    'Delivered',
    'Cancelled',
  ]
  return Array.from({ length: 30 }, (_, day) =>
    Array.from(
      { length: day === 0 ? 18 : 7 + (day % 5) },
      (_, index): AdminOrder => {
        const customer =
          seedCustomers[(day * 3 + index) % seedCustomers.length]!
        const item = seedCatalogue[(day + index) % 7]!
        const quantity = item.unit === 'kg' ? 3 + (index % 4) : 1 + (index % 5)
        const total = item.rate * quantity
        const status =
          day >= 4
            ? index % 9 === 8
              ? 'Cancelled'
              : 'Delivered'
            : statuses[(index + day) % statuses.length]!
        const paid =
          status !== 'Cancelled' && (index + day) % 3 !== 0 ? total : 0
        const created = shiftDay(today, -day)
        return {
          id: `ZP-${String(2480 - day * 20 - index)}`,
          customerId: customer.id,
          branchId: customer.branchId,
          itemId: item.id,
          quantity,
          serviceName: item.name,
          unit: item.unit,
          total,
          paid,
          paidAt: paid ? `${created}T10:30:00+05:30` : '',
          createdAt: `${created}T${String(8 + (index % 10)).padStart(2, '0')}:15:00+05:30`,
          dueDate: shiftDay(created, item.turnaround <= 24 ? 1 : 2),
          status,
          mode:
            status !== 'Out for delivery' && index % 4 === 0
              ? 'Branch drop-off'
              : 'Pickup & delivery',
        }
      },
    ),
  ).flat()
}
