import type { IconName } from '@/components/ui/Icon'
import type { AdminOrder, AdminOrderStatus } from '@/types/admin'

export interface ActivityEntry {
  id: string
  title: string
  orderId: string
  customer: string
  service: string
  quantity: string
  price: number
  source: string
  status: AdminOrderStatus | 'Accepted'
  branchId: string
  branch: string
  at: string
  icon: IconName
  tone: 'blue' | 'pink' | 'green' | 'amber'
  detail: string
}

const source = (value: string | undefined): ActivityEntry['source'] => {
  if (value === 'partner') return 'Rider Booking'
  if (value === 'website') return 'Website'
  if (value === 'customer' || value === 'customer_app' || value === 'mobile') {
    return 'Mobile app'
  }
  return 'Walk-in'
}

const tone = (status: AdminOrderStatus): ActivityEntry['tone'] => {
  if (status === 'Delivered' || status === 'Ready') return 'green'
  if (status === 'Cancelled') return 'amber'
  if (status === 'Pending') return 'blue'
  return 'pink'
}

const icon = (status: AdminOrderStatus): IconName => {
  if (status === 'Delivered' || status === 'Ready') return 'checkCircle'
  if (status === 'Out for delivery') return 'truck'
  if (status === 'In progress') return 'shirt'
  if (status === 'Cancelled') return 'close'
  return 'receipt'
}

export function activityFromOrders(orders: AdminOrder[]): ActivityEntry[] {
  return orders
    .flatMap((order) => {
      const event = [...order.history]
        .filter((entry) => entry.at)
        .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime())
        .at(-1)
      const at = event?.at || order.createdAt
      if (!at) return []
      const orderId = order.orderNumber || order.id
      const quantity = `${order.quantity} ${order.unit === 'kg' ? 'kg' : order.unit === 'piece' ? 'pieces' : 'items'}`
      return [{
        id: event?.id || `${order.backendId || order.id}-created`,
        title: event?.title || 'Order received',
        orderId,
        customer: order.snapshot.customer || order.customerId || 'Customer',
        service: order.serviceName || 'Service order',
        quantity,
        price: order.total,
        source: `${source(order.sourceApplication)}${order.sourceApplication === 'partner' && order.creatorName ? ` – Created by ${order.creatorName}` : ''}`,
        status: order.processingStatus === 'confirmed' ? 'Accepted' : order.status,
        branchId: order.branchId,
        branch: order.snapshot.branch || order.branchId,
        at,
        icon: icon(order.status),
        tone: tone(order.status),
        detail: event?.detail || 'Order recorded in Supabase.',
      } satisfies ActivityEntry]
    })
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
}
