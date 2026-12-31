export interface BranchPaymentPolicy { online: boolean; cashOnDelivery: boolean; cashAtStore: boolean; wallet: boolean; walletPercent: number; walletMinimum: number; clearDuesBeforeWallet: boolean }
export type BranchStatus = 'Active' | 'Paused'
export interface AdminBranch {
  id: string
  code: string
  cityId?: string
  cityState?: string
  area?: string
  latitude?: number | undefined
  longitude?: number | undefined
  serviceRadiusKm?: number
  updatedAt?: string
  opensAt?: string
  closesAt?: string
  name: string
  city: string
  address: string
  manager: string
  phone: string
  email: string
  ownership: 'Company owned' | 'Franchise'
  franchiseOwner: string
  royalty: number
  gst: string
  openedOn: string
  status: BranchStatus
  paymentPolicy?: BranchPaymentPolicy
}
export interface AdminCustomer {
  remote?: boolean
  profileActive?: boolean
  phoneE164?: string
  orderCount?: number
  outstanding?: number
  branchAccounts?: { branchId: string; segment: AdminCustomer['segment']; status: AdminCustomer['status']; joinedOn: string; notes: string; wallet: number; orderCount: number; outstanding: number }[]
  addresses?: { id: string; label: string; recipient: string; phone: string; street: string; locality: string; city: string; state: string; pincode: string; landmark: string; isDefault: boolean }[]
  id: string
  name: string
  email: string
  phone: string
  branchId: string
  address: string
  segment: 'Regular' | 'VIP' | 'Corporate'
  status: 'Active' | 'Inactive'
  joinedOn: string
  notes: string
  wallet: number
}
export interface CatalogueItem {
  id: string
  code: string
  name: string
  category: string
  unit: 'kg' | 'piece' | 'item'
  rate: number
  turnaround: number
  minimum: number
  description: string
  status: 'Active' | 'Inactive'
}
export type AdminOrderStatus =
  | 'Pending'
  | 'In progress'
  | 'Ready'
  | 'Out for delivery'
  | 'Delivered'
  | 'Cancelled'
  | 'Rejected'
export interface AdminOrderCore {
  id: string
  branchId: string
  customerId: string
  itemId: string
  quantity: number
  serviceName: string
  unit: CatalogueItem['unit']
  total: number
  paid: number
  paidAt: string
  createdAt: string
  dueDate: string
  status: AdminOrderStatus
  mode: 'Pickup & delivery' | 'Branch drop-off'
}
export interface OrderLine {
  itemId: string
  /** The immutable public.order_items id used by protected billing RPCs. */
  backendItemId?: string
  code: string
  name: string
  unit: CatalogueItem['unit']
  quantity: number
  rate: number
  amount: number
}
export interface OrderEvent {
  id: string
  at: string
  title: string
  detail: string
  actor: string
  eventType?: string
  fulfillmentId?: string
  status?: string
}
export interface AdminOrder extends AdminOrderCore {
  backendId?: string
  orderNumber?: string
  processingStatus?: string
  sourceApplication?: string
  creatorName?: string
  version?: number
  balanceDue?: number
  walletUsed?: number
  walletBalance?: number
  lines: OrderLine[]
  subtotal: number
  discount: number
  tax?: number
  discountReason: string
  extraCharge: number
  invoiceNumber: string
  invoiceIssued: boolean
  refunded: number
  bagCount: number
  notes: string
  cancellationReason: string
  rejectionReason: string
  snapshot: {
    customer: string
    recipient?: string
    phone: string
    address: string
    pickupAddress?: string
    deliveryAddress?: string
    branch: string
    branchAddress: string
  }
  history: OrderEvent[]
}
export type PaymentMethod = 'Cash' | 'UPI' | 'Card' | 'Bank transfer' | 'Wallet'
export type PaymentOutcome = 'Succeeded' | 'Failed' | 'Cancelled'
export interface Payment {
  id: string
  orderId: string
  customerId: string
  branchId: string
  purpose: 'Order' | 'Wallet top-up'
  amount: number
  method: PaymentMethod
  status: PaymentOutcome
  reference: string
  createdAt: string
}
export interface Refund {
  id: string
  paymentId: string
  orderId: string
  customerId: string
  branchId: string
  amount: number
  destination: 'Original method' | 'Wallet'
  reason: string
  createdAt: string
}
export interface WalletEntry {
  id: string
  customerId: string
  branchId: string
  kind: 'Opening balance' | 'Top-up' | 'Order payment' | 'Refund' | 'Adjustment'
  amount: number
  reference: string
  orderId: string
  note: string
  createdAt: string
}
export interface DeliveryAgent {
  id: string
  name: string
  phone: string
  branchId: string
  branchName?: string
  capacity: number
  activeTaskCount?: number
  completedTaskCount?: number
  taskCount?: number
  status: 'Available' | 'Off duty'
}
export type DeliveryStatus =
  'Scheduled' | 'On route' | 'Completed' | 'Failed' | 'Cancelled'
export interface DeliveryTask {
  id: string
  backendId?: string
  backendOrderId?: string
  orderId: string
  branchId: string
  agentId: string
  version?: number
  assignmentVersion?: number
  bookingSlotId?: string
  kind: 'Pickup' | 'Delivery'
  date: string
  window: 'Morning · 9 AM–12 PM' | 'Afternoon · 12–4 PM' | 'Evening · 4–8 PM'
  status: DeliveryStatus
  notes: string
  history: OrderEvent[]
  handover?: { verifiedAt: string; actor: string; bags: number; garments: number; photo: string; notes: string }
  branchReceivedAt?: string
  branchReceiptReady?: boolean
}
export interface NewOrderInput {
  branchId: string
  customerId: string
  lines: { itemId: string; quantity: number }[]
  discountType: 'fixed' | 'percent'
  discountValue: number
  discountReason: string
  extraCharge: number
  dueDate: string
  mode: AdminOrderCore['mode']
  address: string
  notes: string
  bagCount: number
}
export interface AdminNotice {
  id: string
  title: string
  detail: string
  branchId: string
  orderId: string
  read: boolean
  createdAt: string
}
export interface AdminTask {
  id: string
  branchId: string
  title: string
  detail: string
  done: boolean
}
export interface AdminState {
  branches: AdminBranch[]
  customers: AdminCustomer[]
  catalogue: CatalogueItem[]
  orders: AdminOrder[]
  notices: AdminNotice[]
  tasks: AdminTask[]
  profileName: string
  payments: Payment[]
  refunds: Refund[]
  ledger: WalletEntry[]
  agents: DeliveryAgent[]
  deliveries: DeliveryTask[]
}
