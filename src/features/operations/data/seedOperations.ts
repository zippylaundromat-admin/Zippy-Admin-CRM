import type {
  AdminOrderCore,
  AdminOrder,
  AdminCustomer,
  AdminBranch,
  CatalogueItem,
  Payment,
  Refund,
  WalletEntry,
  DeliveryAgent,
  DeliveryTask,
} from '@/types/admin'
import { dayKey, shiftDay } from '@/utils/date'
export function seedOperations(
  core: AdminOrderCore[],
  customers: AdminCustomer[],
  branches: AdminBranch[],
  catalogue: CatalogueItem[],
) {
  const orders: AdminOrder[] = core.map((row) => {
    const customer = customers.find((item) => item.id === row.customerId)!,
      branch = branches.find((item) => item.id === row.branchId)!,
      service = catalogue.find((item) => item.id === row.itemId)!
    return {
      ...row,
      lines: [
        {
          itemId: row.itemId,
          code: service.code,
          name: row.serviceName,
          unit: row.unit,
          quantity: row.quantity,
          rate: service.rate,
          amount: row.total,
        },
      ],
      subtotal: row.total,
      discount: 0,
      discountReason: '',
      extraCharge: 0,
      invoiceNumber: `DEMO-INV-${row.id}`,
      invoiceIssued: true,
      refunded: 0,
      bagCount: row.quantity > 4 ? 2 : 1,
      notes: '',
      cancellationReason:
        row.status === 'Cancelled' ? 'Customer changed the pickup plan.' : '',
      rejectionReason: '',
      snapshot: {
        customer: customer.name,
        phone: customer.phone,
        address: customer.address,
        branch: branch.name,
        branchAddress: branch.address,
      },
      history: [
        {
          id: `${row.id}-H1`,
          at: row.createdAt,
          title: 'Order created',
          detail:
            'Historical demo record imported with its original service and rate.',
          actor: 'Demo import',
        },
        ...(row.status !== 'Pending'
          ? [
              {
                id: `${row.id}-H2`,
                at: row.createdAt,
                title: row.status,
                detail: 'Recorded sample milestone.',
                actor: 'Demo import',
              },
            ]
          : []),
      ],
    }
  })
  const cancelled = orders.find((row) => row.status === 'Cancelled')
  if (cancelled) {
    cancelled.paid = cancelled.total
    cancelled.paidAt = cancelled.createdAt
    cancelled.refunded = cancelled.total
  }
  const partial = orders.find(
    (row) => row.status === 'Delivered' && row.paid > 100,
  )
  if (partial) partial.refunded = 50
  const payments: Payment[] = orders
    .filter((row) => row.paid > 0)
    .map((row, index) => ({
      id: `PAY-${index + 1001}`,
      orderId: row.id,
      customerId: row.customerId,
      branchId: row.branchId,
      purpose: 'Order',
      amount: row.paid,
      method:
        index % 9 === 0 && row.status !== 'Cancelled' && row !== partial
          ? 'Wallet'
          : index % 3 === 0
            ? 'Cash'
            : index % 3 === 1
              ? 'UPI'
              : 'Card',
      status: 'Succeeded',
      reference: `SAMPLE-${index + 8100}`,
      createdAt: row.paidAt,
    }))
  const refunds: Refund[] = [cancelled, partial]
    .filter((row): row is AdminOrder => !!row)
    .map((row, index) => ({
      id: `RF-${1001 + index}`,
      paymentId: payments.find((payment) => payment.orderId === row.id)!.id,
      orderId: row.id,
      customerId: row.customerId,
      branchId: row.branchId,
      amount: row.refunded,
      destination: 'Original method',
      reason:
        index === 0
          ? 'Cancelled sample order.'
          : 'Sample service goodwill refund.',
      createdAt: row.createdAt,
    }))
  const ledger: WalletEntry[] = customers.flatMap((customer) => {
    const walletPayments = payments.filter(
      (payment) =>
        payment.customerId === customer.id && payment.method === 'Wallet',
    )
    const opening =
      customer.wallet +
      walletPayments.reduce((sum, payment) => sum + payment.amount, 0)
    return [
      {
        id: `WL-OPEN-${customer.id}`,
        customerId: customer.id,
        branchId: customer.branchId,
        kind: 'Opening balance' as const,
        amount: opening,
        reference: 'Sample opening balance',
        orderId: '',
        note: 'Imported balance before the displayed order history.',
        createdAt: `${shiftDay(dayKey(), -40)}T09:00:00+05:30`,
      },
      ...walletPayments.map((payment) => ({
        id: `WL-${payment.id}`,
        customerId: customer.id,
        branchId: payment.branchId,
        kind: 'Order payment' as const,
        amount: -payment.amount,
        reference: payment.id,
        orderId: payment.orderId,
        note: 'Sample wallet-funded order.',
        createdAt: payment.createdAt,
      })),
    ]
  })
  const sample = orders.find((row) => row.status === 'Pending')!
  payments.unshift({
    id: 'PAY-FAILED',
    orderId: sample.id,
    customerId: sample.customerId,
    branchId: sample.branchId,
    purpose: 'Order',
    amount: sample.total,
    method: 'UPI',
    status: 'Failed',
    reference: 'Demo gateway timeout',
    createdAt: sample.createdAt,
  })
  const agents: DeliveryAgent[] = [
    {
      id: 'DA-1',
      name: 'Rahul Verma',
      phone: '9876502001',
      branchId: 'BR-001',
      capacity: 12,
      status: 'Available',
    },
    {
      id: 'DA-2',
      name: 'Neha Das',
      phone: '9876502002',
      branchId: 'BR-002',
      capacity: 10,
      status: 'Available',
    },
    {
      id: 'DA-3',
      name: 'Sameer Shaikh',
      phone: '9876502003',
      branchId: 'BR-003',
      capacity: 12,
      status: 'Available',
    },
    {
      id: 'DA-4',
      name: 'Pooja Patil',
      phone: '9876502004',
      branchId: 'BR-004',
      capacity: 10,
      status: 'Available',
    },
    {
      id: 'DA-5',
      name: 'Kunal Roy',
      phone: '9876502005',
      branchId: 'BR-001',
      capacity: 8,
      status: 'Off duty',
    },
  ]
  agents.push(
    {
      id: 'DA-6',
      name: 'Megha Sethi',
      phone: '9876502006',
      branchId: 'BR-001',
      capacity: 10,
      status: 'Available',
    },
    {
      id: 'DA-7',
      name: 'Nitin Kumar',
      phone: '9876502007',
      branchId: 'BR-002',
      capacity: 10,
      status: 'Available',
    },
    {
      id: 'DA-8',
      name: 'Zoya Mirza',
      phone: '9876502008',
      branchId: 'BR-003',
      capacity: 10,
      status: 'Available',
    },
    {
      id: 'DA-9',
      name: 'Anmol Pawar',
      phone: '9876502009',
      branchId: 'BR-004',
      capacity: 10,
      status: 'Available',
    },
  )
  const deliveries: DeliveryTask[] = orders
    .filter(
      (row) =>
        row.mode === 'Pickup & delivery' &&
        ['Pending', 'Ready', 'Out for delivery', 'Delivered'].includes(
          row.status,
        ),
    )
    .slice(0, 11)
    .map((row, index) => ({
      id: `DL-${1200 + index}`,
      orderId: row.id,
      branchId: row.branchId,
      agentId: agents.find((agent) => agent.branchId === row.branchId)!.id,
      kind: row.status === 'Pending' ? 'Pickup' : 'Delivery',
      date: dayKey(),
      window: index % 2 === 0 ? 'Morning · 9 AM–12 PM' : 'Afternoon · 12–4 PM',
      status:
        row.status === 'Out for delivery'
          ? 'On route'
          : row.status === 'Delivered'
            ? 'Completed'
            : 'Scheduled',
      notes: 'Sample route assignment.',
      history: [
        {
          id: `DL-${index}-H`,
          at: row.createdAt,
          title: 'Sample assignment',
          detail: 'Imported demo delivery task.',
          actor: 'Demo import',
        },
      ],
    }))
  return { orders, payments, refunds, ledger, agents, deliveries }
}
