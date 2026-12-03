import type { IconName } from '@/components/ui/Icon'
import type { AdminOrderStatus } from '@/types/admin'

export interface ActivityEntry {
  id: string
  title: string
  orderId: string
  customer: string
  service: string
  quantity: string
  price: number
  source: 'Mobile app' | 'Website' | 'Walk-in'
  status: AdminOrderStatus
  branchId: string
  branch: string
  at: string
  icon: IconName
  tone: 'blue' | 'pink' | 'green' | 'amber'
  detail: string
}

// Fixed Dashboard samples, independent of operational orders.
export const recentActivity: ActivityEntry[] = [
  {
    id: 'ACT-010', title: 'Order received', orderId: 'DEMO-1010',
    customer: 'Ananya Sharma', service: 'Wash & fold', quantity: '4 kg', price: 360,
    source: 'Walk-in', status: 'Pending', branchId: 'BR-001', branch: 'Indiranagar',
    at: '2026-12-01T11:45:00+05:30', icon: 'receipt', tone: 'blue',
    detail: 'Garments received at the branch and awaiting processing.',
  },
  {
    id: 'ACT-009', title: 'Payment recorded', orderId: 'DEMO-1009',
    customer: 'Rahul Mehta', service: 'Dry cleaning', quantity: '4 pieces', price: 640,
    source: 'Mobile app', status: 'In progress', branchId: 'BR-002', branch: 'Koramangala',
    at: '2026-12-01T11:32:00+05:30', icon: 'wallet', tone: 'pink',
    detail: 'A sample UPI payment of ₹640 was recorded. Cleaning is in progress.',
  },
  {
    id: 'ACT-008', title: 'Order ready', orderId: 'DEMO-1008',
    customer: 'Priya Shah', service: 'Dry cleaning', quantity: '3 pieces', price: 480,
    source: 'Website', status: 'Ready', branchId: 'BR-003', branch: 'Bandra West',
    at: '2026-12-01T11:20:00+05:30', icon: 'checkCircle', tone: 'green',
    detail: 'Dry cleaning is complete. The order is ready for collection.',
  },
  {
    id: 'ACT-007', title: 'Delivery dispatched', orderId: 'DEMO-1007',
    customer: 'Vikram Joshi', service: 'Wash & iron', quantity: '5 kg', price: 600,
    source: 'Mobile app', status: 'Out for delivery', branchId: 'BR-004', branch: 'Koregaon Park',
    at: '2026-12-01T11:05:00+05:30', icon: 'truck', tone: 'blue',
    detail: 'Finished garments have been dispatched for delivery.',
  },
  {
    id: 'ACT-006', title: 'Order received', orderId: 'DEMO-1006',
    customer: 'Neha Rao', service: 'Steam ironing', quantity: '6 pieces', price: 180,
    source: 'Walk-in', status: 'Pending', branchId: 'BR-005', branch: 'Whitefield',
    at: '2026-12-01T10:50:00+05:30', icon: 'receipt', tone: 'amber',
    detail: 'Six garments were received for steam ironing.',
  },
  {
    id: 'ACT-005', title: 'Care stage updated', orderId: 'DEMO-1005',
    customer: 'Arjun Kapoor', service: 'Wash & fold', quantity: '3 kg', price: 270,
    source: 'Website', status: 'In progress', branchId: 'BR-001', branch: 'Indiranagar',
    at: '2026-12-01T10:35:00+05:30', icon: 'shirt', tone: 'blue',
    detail: 'The order moved from Pending to In progress.',
  },
  {
    id: 'ACT-004', title: 'Order delivered', orderId: 'DEMO-1004',
    customer: 'Sneha Nair', service: 'Wash & iron', quantity: '4 kg', price: 480,
    source: 'Mobile app', status: 'Delivered', branchId: 'BR-002', branch: 'Koramangala',
    at: '2026-12-01T10:18:00+05:30', icon: 'checkCircle', tone: 'green',
    detail: 'Delivery was completed and the garments were handed to the customer.',
  },
  {
    id: 'ACT-003', title: 'Invoice prepared', orderId: 'DEMO-1003',
    customer: 'Rohan Desai', service: 'Dry cleaning', quantity: '2 pieces', price: 320,
    source: 'Walk-in', status: 'Ready', branchId: 'BR-003', branch: 'Bandra West',
    at: '2026-12-01T10:02:00+05:30', icon: 'receipt', tone: 'pink',
    detail: 'An invoice was prepared for the completed dry cleaning order.',
  },
  {
    id: 'ACT-002', title: 'Pickup scheduled', orderId: 'DEMO-1002',
    customer: 'Aditi Kulkarni', service: 'Wash & fold', quantity: '5 kg', price: 450,
    source: 'Website', status: 'Pending', branchId: 'BR-004', branch: 'Koregaon Park',
    at: '2026-12-01T09:45:00+05:30', icon: 'calendar', tone: 'amber',
    detail: 'Pickup is scheduled for the afternoon collection window.',
  },
  {
    id: 'ACT-001', title: 'Order cancelled', orderId: 'DEMO-1001',
    customer: 'Kiran Reddy', service: 'Steam ironing', quantity: '4 pieces', price: 120,
    source: 'Mobile app', status: 'Cancelled', branchId: 'BR-005', branch: 'Whitefield',
    at: '2026-12-01T09:30:00+05:30', icon: 'close', tone: 'amber',
    detail: 'The customer cancelled before processing started.',
  },
]
