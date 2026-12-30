import type {
  AdminState,
  AdminOrder,
  NewOrderInput,
  PaymentMethod,
  PaymentOutcome,
  DeliveryTask,
} from '@/types/admin'
import { dayKey, shiftDay, makeId } from '@/utils/date'
import {
  orderDue,
  priceOrder,
  roundMoney,
} from '@/features/orders/utils/orderPricing'
export type Operation =
  | { type: 'branchPaymentPolicy'; id: string; policy: import('@/types/admin').BranchPaymentPolicy }
  | { type: 'customerHandover'; id: string; otp: string; bags: number; garments: number; photo: string; notes: string; confirmed: boolean }
  | { type: 'crmCustomerHandover'; id: string; bags: number; garments: number; photo: string; notes: string; confirmed: boolean }
  | { type: 'createOrder'; id: string; input: NewOrderInput }
  | { type: 'issueInvoice'; id: string }
  | { type: 'advance'; id: string }
  | { type: 'cancelOrder'; id: string; reason: string }
  | {
      type: 'payment'
      id: string
      orderId: string
      amount: number
      method: PaymentMethod
      outcome: PaymentOutcome
      reference: string
    }
  | {
      type: 'refund'
      id: string
      paymentId: string
      amount: number
      destination: 'Original method' | 'Wallet'
      reason: string
    }
  | {
      type: 'topup'
      id: string
      customerId: string
      branchId: string
      amount: number
      method: Exclude<PaymentMethod, 'Wallet'>
      outcome: PaymentOutcome
      reference: string
    }
  | {
      type: 'adjustWallet'
      id: string
      customerId: string
      branchId: string
      amount: number
      reason: string
    }
  | {
      type: 'assign'
      id: string
      orderId: string
      agentId: string
      kind: DeliveryTask['kind']
      date: string
      window: DeliveryTask['window']
      notes: string
    }
  | {
      type: 'reassign'
      id: string
      agentId: string
      date: string
      window: DeliveryTask['window']
      notes: string
    }
  | {
      type: 'deliveryAction'
      id: string
      action: 'start' | 'complete' | 'fail' | 'cancel'
      reason: string
      allowDue: boolean
      branchReceived?: boolean
    }
export interface OperationResult {
  state: AdminState
  error: string | null
  id: string
  message: string
}
const live = (status: string) => status === 'Scheduled' || status === 'On route'
const validMoney = (amount: number) =>
  Number.isFinite(amount) &&
  amount > 0 &&
  amount <= 1000000 &&
  Math.abs(amount * 100 - Math.round(amount * 100)) < 0.00001
export function applyOperation(
  state: AdminState,
  action: Operation,
): OperationResult {
  const at = new Date().toISOString()
  const error = (text: string): OperationResult => ({
    state,
    error: text,
    id: '',
    message: '',
  })
  const done = (
    next: AdminState,
    id: string,
    message: string,
  ): OperationResult => ({ state: next, id, message, error: null })
  const event = (title: string, detail: string) => ({
    id: makeId('EV'),
    at,
    title,
    detail,
    actor: state.profileName,
  })
  const replaceOrder = (next: AdminState, order: AdminOrder) => ({
    ...next,
    orders: next.orders.map((row) => (row.id === order.id ? order : row)),
  })
  const walletBalance = (customerId: string) =>
    roundMoney(
      state.ledger
        .filter((row) => row.customerId === customerId)
        .reduce((sum, row) => sum + row.amount, 0),
    )
  const syncWallets = (next: AdminState): AdminState => ({
    ...next,
    customers: next.customers.map((customer) => ({
      ...customer,
      wallet: roundMoney(
        next.ledger
          .filter((row) => row.customerId === customer.id)
          .reduce((sum, row) => sum + row.amount, 0),
      ),
    })),
  })
  if (action.type === 'createOrder') {
    if (state.orders.some((row) => row.id === action.id))
      return done(state, action.id, 'This order has already been created.')
    const input = action.input,
      branch = state.branches.find(
        (row) => row.id === input.branchId && row.status === 'Active',
      ),
      customer = state.customers.find(
        (row) => row.id === input.customerId && row.status === 'Active',
      )
    if (!branch || !customer)
      return error('Choose an active branch and customer.')
    if (
      !input.lines.length ||
      input.lines.length > 20 ||
      new Set(input.lines.map((row) => row.itemId)).size !== input.lines.length
    )
      return error(
        'Choose 1–20 distinct services; combine duplicate service quantities.',
      )
    for (const line of input.lines) {
      const item = state.catalogue.find(
        (row) => row.id === line.itemId && row.status === 'Active',
      )
      if (
        !item ||
        !Number.isFinite(line.quantity) ||
        line.quantity < item.minimum ||
        line.quantity > (item.unit === 'kg' ? 1000 : 100) ||
        (item.unit !== 'kg' && !Number.isInteger(line.quantity)) ||
        (item.unit === 'kg' &&
          Math.abs(line.quantity * 10 - Math.round(line.quantity * 10)) >
            0.00001)
      )
        return error(
          'Use active services, respect minimum quantities, and enter whole piece/item counts or kg in 0.1 increments (maximum 100 pieces/items or 1000 kg per line).',
        )
    }
    const bill = priceOrder(input, state.catalogue)
    if (
      !Number.isFinite(input.discountValue) ||
      input.discountValue < 0 ||
      (input.discountType === 'percent'
        ? input.discountValue > 100
        : input.discountValue > bill.subtotal) ||
      !Number.isFinite(input.extraCharge) ||
      input.extraCharge < 0 ||
      input.extraCharge > 10000 ||
      bill.total <= 0 ||
      bill.total > 1000000
    )
      return error(
        'Check the discount and charges. The total must be between ₹0.01 and ₹10,00,000.',
      )
    if (bill.discount > 0 && input.discountReason.trim().length < 3)
      return error('Add a reason for the discount.')
    if (
      input.dueDate < dayKey() ||
      input.dueDate > shiftDay(dayKey(), 30) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)
    )
      return error('Choose a due date within the next 30 days.')
    if (input.mode === 'Pickup & delivery' && input.address.trim().length < 8)
      return error('Enter a complete collection/delivery address.')
    if (
      !Number.isInteger(input.bagCount) ||
      input.bagCount < 1 ||
      input.bagCount > 20
    )
      return error('Use 1–20 bags.')
    const earliest = shiftDay(
      dayKey(),
      Math.max(
        1,
        ...input.lines.map((line) =>
          Math.ceil(
            (state.catalogue.find((item) => item.id === line.itemId)
              ?.turnaround ?? 24) / 24,
          ),
        ),
      ),
    )
    if (input.dueDate < earliest)
      return error(
        'The due date is earlier than the longest selected service turnaround.',
      )
    const first = bill.lines[0]!
    const order: AdminOrder = {
      id: action.id,
      branchId: branch.id,
      customerId: customer.id,
      itemId: first.itemId,
      serviceName:
        bill.lines.length > 1
          ? `${first.name} + ${bill.lines.length - 1} more`
          : first.name,
      quantity: first.quantity,
      unit: first.unit,
      ...bill,
      extraCharge: roundMoney(input.extraCharge),
      discountReason: input.discountReason.trim(),
      paid: 0,
      paidAt: '',
      refunded: 0,
      createdAt: at,
      dueDate: input.dueDate,
      status: 'Pending',
      mode: input.mode,
      invoiceNumber: `DEMO-INV-${action.id}`,
      invoiceIssued: false,
      bagCount: input.bagCount,
      notes: input.notes.trim(),
      cancellationReason: '',
      rejectionReason: '',
      snapshot: {
        customer: customer.name,
        phone: customer.phone,
        address: input.address.trim() || customer.address,
        branch: branch.name,
        branchAddress: branch.address,
      },
      history: [
        event(
          'Order created',
          'Service prices and customer details captured for this demo order.',
        ),
      ],
    }
    return done(
      { ...state, orders: [order, ...state.orders] },
      order.id,
      `${order.id} created. Prices are saved; no live booking was made.`,
    )
  }
  if (action.type === 'branchPaymentPolicy') {
    const policy = action.policy
    if (!state.branches.some(branch => branch.id === action.id)) return error('Choose an existing branch.')
    if (!['online', 'cashOnDelivery', 'cashAtStore', 'wallet', 'clearDuesBeforeWallet'].every(key => typeof policy[key as keyof typeof policy] === 'boolean') || !Number.isInteger(policy.walletPercent) || policy.walletPercent < 1 || policy.walletPercent > 100 || !Number.isFinite(policy.walletMinimum) || policy.walletMinimum < 0 || policy.walletMinimum > 1000000 || Math.abs(policy.walletMinimum * 100 - Math.round(policy.walletMinimum * 100)) > 0.00001) return error('Use a whole wallet percentage from 1–100 and a valid non-negative minimum balance.')
    if (!policy.online && !policy.cashAtStore && !policy.cashOnDelivery && !policy.wallet) return error('Keep at least one payment method enabled.')
    return done({ ...state, branches: state.branches.map(branch => branch.id === action.id ? { ...branch, paymentPolicy: { ...policy } } : branch) }, action.id, 'Branch payment policy saved for subsequent demo payments.')
  }
  if (action.type === 'payment' || action.type === 'topup') {
    if (state.payments.some((row) => row.id === action.id))
      return done(
        state,
        action.id,
        'This payment attempt has already been recorded.',
      )
    if (!validMoney(action.amount))
      return error(
        'Enter a positive amount with at most two decimal places, up to ₹10,00,000.',
      )
    const order =
      action.type === 'payment'
        ? state.orders.find((row) => row.id === action.orderId)
        : undefined
    if (
      action.type === 'payment' &&
      (!order ||
        order.status === 'Cancelled' ||
        Math.round(action.amount * 100) > Math.round(orderDue(order) * 100))
    )
      return error(
        'Payment cannot exceed the current balance or be applied to a cancelled order.',
      )
    const customerId =
      order?.customerId ?? (action.type === 'topup' ? action.customerId : '')
    const branchId =
      order?.branchId ?? (action.type === 'topup' ? action.branchId : '')
    if (
      !state.customers.some((row) => row.id === customerId) ||
      !state.branches.some((row) => row.id === branchId)
    )
      return error('Choose a valid customer and branch.')
    if (
      (action.method === 'Cash' || action.method === 'Wallet') &&
      action.outcome !== 'Succeeded'
    )
      return error(
        'Cash and wallet entries use a successful local recording only.',
      )
    if (
      action.method === 'Wallet' &&
      Math.round(action.amount * 100) >
        Math.round(walletBalance(customerId) * 100)
    )
      return error(
        'Insufficient wallet balance. Use another method or top up the wallet.',
      )
    const policy = state.branches.find(branch => branch.id === branchId)?.paymentPolicy
    if (order && policy) {
      if (action.method === 'Cash' && !(order.mode === 'Branch drop-off' ? policy.cashAtStore : policy.cashOnDelivery)) return error('Cash is disabled for this order mode by the branch payment policy.')
      if (['UPI', 'Card', 'Bank transfer'].includes(action.method) && !policy.online) return error('Online payment methods are disabled by this branch.')
      if (action.method === 'Wallet') {
        if (!policy.wallet) return error('Wallet payments are disabled by this branch.')
        if (walletBalance(customerId) < policy.walletMinimum) return error('The wallet balance is below the branch minimum of ' + policy.walletMinimum + ' INR.')
        const used = state.payments.filter(payment => payment.orderId === order.id && payment.method === 'Wallet' && payment.status === 'Succeeded').reduce((sum, payment) => sum + payment.amount, 0)
        if (Math.round((used + action.amount) * 100) > Math.floor(Math.round(order.total * 100) * policy.walletPercent / 100)) return error('Wallet payments exceed this branch’s ' + policy.walletPercent + '% order limit.')
        if (policy.clearDuesBeforeWallet && state.orders.some(other => other.customerId === customerId && other.id !== order.id && other.status !== 'Cancelled' && orderDue(other) > 0)) return error('Clear this customer’s other order dues before using their wallet.')
      }
    }
    const payment = {
      id: action.id,
      orderId: order?.id ?? '',
      customerId,
      branchId,
      purpose:
        action.type === 'topup'
          ? ('Wallet top-up' as const)
          : ('Order' as const),
      amount: roundMoney(action.amount),
      method: action.method,
      status: action.outcome,
      reference: action.reference.trim() || 'Local demo recording',
      createdAt: at,
    }
    let next = { ...state, payments: [payment, ...state.payments] }
    if (action.outcome === 'Succeeded') {
      if (order)
        next = replaceOrder(next, {
          ...order,
          paid: roundMoney(order.paid + action.amount),
          paidAt: at,
          history: [
            ...order.history,
            event(
              'Payment recorded',
              `${action.amount} INR via ${action.method}.`,
            ),
          ],
        })
      if (action.type === 'topup' || action.method === 'Wallet')
        next = syncWallets({
          ...next,
          ledger: [
            ...next.ledger,
            {
              id: `${action.id}-WL`,
              customerId,
              branchId,
              kind: action.type === 'topup' ? 'Top-up' : 'Order payment',
              amount: action.type === 'topup' ? action.amount : -action.amount,
              orderId: order?.id ?? '',
              reference: action.id,
              note:
                action.type === 'topup'
                  ? `Demo wallet top-up.${action.reference.trim() ? ` Reference: ${action.reference.trim()}` : ''}`
                  : 'Wallet applied to order.',
              createdAt: at,
            },
          ],
        })
    }
    return done(
      next,
      action.id,
      action.outcome === 'Succeeded'
        ? 'Demo payment recorded. No real money moved.'
        : `${action.outcome} attempt saved; balances are unchanged.`,
    )
  }
  if (action.type === 'refund') {
    if (state.refunds.some((row) => row.id === action.id))
      return done(state, action.id, 'This refund has already been recorded.')
    const payment = state.payments.find(
      (row) =>
        row.id === action.paymentId &&
        row.status === 'Succeeded' &&
        row.purpose === 'Order',
    )
    if (
      !payment ||
      !validMoney(action.amount) ||
      action.reason.trim().length < 3
    )
      return error(
        'Choose a successful order payment, a valid refund amount and a reason.',
      )
    const remaining = roundMoney(
      payment.amount -
        state.refunds
          .filter((row) => row.paymentId === payment.id)
          .reduce((sum, row) => sum + row.amount, 0),
    )
    if (Math.round(action.amount * 100) > Math.round(remaining * 100))
      return error('The refund exceeds the unrefunded amount of this payment.')
    if (payment.method === 'Wallet' && action.destination !== 'Wallet')
      return error('Wallet-funded payments must be refunded to the wallet.')
    const order = state.orders.find((row) => row.id === payment.orderId)!
    const refund = {
      id: action.id,
      paymentId: payment.id,
      orderId: order.id,
      customerId: order.customerId,
      branchId: order.branchId,
      amount: roundMoney(action.amount),
      destination: action.destination,
      reason: action.reason.trim(),
      createdAt: at,
    }
    let next = replaceOrder(
      { ...state, refunds: [refund, ...state.refunds] },
      {
        ...order,
        refunded: roundMoney(order.refunded + action.amount),
        history: [
          ...order.history,
          event(
            'Refund recorded',
            `${action.amount} INR to ${action.destination.toLowerCase()}: ${action.reason.trim()}`,
          ),
        ],
      },
    )
    if (action.destination === 'Wallet')
      next = syncWallets({
        ...next,
        ledger: [
          ...next.ledger,
          {
            id: `${action.id}-WL`,
            customerId: order.customerId,
            branchId: order.branchId,
            kind: 'Refund',
            amount: action.amount,
            reference: action.id,
            orderId: order.id,
            note: action.reason.trim(),
            createdAt: at,
          },
        ],
      })
    return done(
      next,
      action.id,
      'Demo refund recorded once. No bank or gateway was contacted.',
    )
  }
  if (action.type === 'adjustWallet') {
    if (state.ledger.some((row) => row.id === action.id))
      return done(
        state,
        action.id,
        'This wallet adjustment has already been recorded.',
      )
    if (
      !state.customers.some((row) => row.id === action.customerId) ||
      !state.branches.some((row) => row.id === action.branchId) ||
      !validMoney(Math.abs(action.amount)) ||
      action.reason.trim().length < 3
    )
      return error(
        'Choose a customer, branch, valid amount and adjustment reason.',
      )
    if (
      Math.round((walletBalance(action.customerId) + action.amount) * 100) < 0
    )
      return error('This debit would overdraw the wallet.')
    return done(
      syncWallets({
        ...state,
        ledger: [
          ...state.ledger,
          {
            id: action.id,
            customerId: action.customerId,
            branchId: action.branchId,
            kind: 'Adjustment',
            amount: action.amount,
            reference: 'Administrative adjustment',
            orderId: '',
            note: action.reason.trim(),
            createdAt: at,
          },
        ],
      }),
      action.id,
      'Demo wallet adjustment recorded. This is not a cash payment.',
    )
  }
  if (
    action.type === 'issueInvoice' ||
    action.type === 'advance' ||
    action.type === 'cancelOrder'
  ) {
    const order = state.orders.find((row) => row.id === action.id)
    if (!order) return error('This order is unavailable.')
    if (action.type === 'issueInvoice') {
      if (order.status === 'Cancelled')
        return error('A cancelled order has a void invoice.')
      if (order.invoiceIssued)
        return done(
          state,
          order.id,
          'The invoice is already issued in this demo.',
        )
      return done(
        replaceOrder(state, {
          ...order,
          invoiceIssued: true,
          history: [
            ...order.history,
            event('Demo invoice issued', order.invoiceNumber),
          ],
        }),
        order.id,
        'Demo invoice issued. This is not a legal tax invoice.',
      )
    }
    if (action.type === 'cancelOrder') {
      if (state.deliveries.some(task => task.orderId === order.id && live(task.status) && task.handover)) return error('Complete the verified pickup’s branch receipt before cancelling this order.')
      if (
        !['Pending', 'In progress'].includes(order.status) ||
        action.reason.trim().length < 3
      )
        return error(
          'Only pending or in-progress orders can be cancelled, with a reason.',
        )
      const next = replaceOrder(state, {
        ...order,
        status: 'Cancelled',
        cancellationReason: action.reason.trim(),
        history: [
          ...order.history,
          event('Order cancelled', action.reason.trim()),
        ],
      })
      return done(
        {
          ...next,
          deliveries: next.deliveries.map((task) =>
            task.orderId === order.id && live(task.status)
              ? {
                  ...task,
                  status: 'Cancelled',
                  history: [
                    ...task.history,
                    event('Task cancelled', 'The order was cancelled.'),
                  ],
                }
              : task,
          ),
        },
        order.id,
        'Order cancelled. Any recorded payments require an explicit refund.',
      )
    }
    if (
      state.deliveries.some(
        (task) => task.orderId === order.id && live(task.status),
      )
    )
      return error(
        'Use the active pickup/delivery assignment to update this order’s progress.',
      )
    const stages =
      order.mode === 'Branch drop-off'
        ? (['Pending', 'In progress', 'Ready', 'Delivered'] as const)
        : ([
            'Pending',
            'In progress',
            'Ready',
            'Out for delivery',
            'Delivered',
          ] as const)
    const index = (stages as readonly string[]).indexOf(order.status),
      next = stages[index + 1]
    if (index < 0 || !next) return error('This order has no further stage.')
    return done(
      replaceOrder(state, {
        ...order,
        status: next,
        history: [
          ...order.history,
          event(next, 'Manual demo stage update. No dispatch was sent.'),
        ],
      }),
      order.id,
      `${order.id} moved to ${next.toLowerCase()}.`,
    )
  }
  if (action.type === 'assign' || action.type === 'reassign') {
    const existing =
      action.type === 'reassign'
        ? state.deliveries.find((task) => task.id === action.id)
        : undefined
    if (
      action.type === 'assign' &&
      state.deliveries.some((task) => task.id === action.id)
    )
      return done(state, action.id, 'This assignment is already recorded.')
    if (
      action.type === 'reassign' &&
      (!existing || existing.status !== 'Scheduled')
    )
      return error('Only scheduled tasks can be reassigned.')
    const order = state.orders.find(
      (row) =>
        row.id ===
        (action.type === 'assign' ? action.orderId : existing?.orderId),
    )
    const kind = action.type === 'assign' ? action.kind : existing!.kind
    const agent = state.agents.find(
      (row) => row.id === action.agentId && row.status === 'Available',
    )
    if (
      !order ||
      order.mode !== 'Pickup & delivery' ||
      !agent ||
      agent.branchId !== order.branchId ||
      !state.branches.some(
        (row) => row.id === order.branchId && row.status === 'Active',
      )
    )
      return error(
        'Choose an available rider from the active order branch. Drop-off orders do not require a rider.',
      )
    if (
      kind === 'Pickup'
        ? order.status !== 'Pending'
        : !['Ready', 'Out for delivery'].includes(order.status)
    )
      return error(
        'Pickups require pending orders; deliveries require ready or manually dispatched orders.',
      )
    if (
      state.deliveries.some(
        (task) =>
          task.orderId === order.id &&
          task.kind === kind &&
          live(task.status) &&
          task.id !== existing?.id,
      )
    )
      return error('This order already has an active assignment of this type.')
    if (
      state.deliveries.filter(
        (task) =>
          task.agentId === agent.id &&
          live(task.status) &&
          task.id !== existing?.id,
      ).length >= agent.capacity
    )
      return error('This rider is at capacity. Choose another rider.')
    if (action.date < dayKey() || action.date > shiftDay(dayKey(), 14))
      return error('Choose a route date within the next 14 days.')
    const task: DeliveryTask = {
      id: action.id,
      orderId: order.id,
      branchId: order.branchId,
      agentId: agent.id,
      kind,
      date: action.date,
      window: action.window,
      status:
        existing?.status ??
        (order.status === 'Out for delivery' ? 'On route' : 'Scheduled'),
      notes: action.notes.trim(),
      history: [
        ...(existing?.history ?? []),
        event(
          existing ? 'Task reassigned' : 'Task assigned',
          `${agent.name} · ${action.date} · ${action.window}`,
        ),
      ],
    }
    return done(
      {
        ...replaceOrder(state, {
          ...order,
          history: [
            ...order.history,
            event(
              existing ? 'Route task reassigned' : 'Route task assigned',
              `${kind} · ${agent.name} · ${action.date}`,
            ),
          ],
        }),
        deliveries: existing
          ? state.deliveries.map((row) => (row.id === task.id ? task : row))
          : [task, ...state.deliveries],
      },
      task.id,
      'Demo assignment saved. No rider was contacted.',
    )
  }
  const task = state.deliveries.find((row) => row.id === action.id)
  if (!task || !live(task.status))
    return error('This task is no longer active.')
  const order = state.orders.find((row) => row.id === task.orderId)!
  if (order.status === 'Cancelled')
    return error('This order has been cancelled.')
  if (action.type === 'customerHandover' || action.type === 'crmCustomerHandover') {
    if (task.status !== 'On route' || task.handover) return error('Start the route first. A verified handover cannot be repeated.')
    if (action.type === 'customerHandover' && action.otp !== (task.kind === 'Pickup' ? '123456' : '654321')) return error('Enter the correct six-digit demo customer OTP.')
    if (!action.confirmed) return error('Confirm the garments and customer handover.')
    if (task.kind === 'Pickup' && (!Number.isInteger(action.bags) || action.bags < 1 || action.bags > 100 || !Number.isInteger(action.garments) || action.garments < 1 || action.garments > 1000 || !action.photo.trim() || action.photo.length > 255)) return error('Record valid garment and bag counts and a pickup photo reference.')
    if (action.notes.length > 300) return error('Keep handover notes within 300 characters.')
    const handover = { verifiedAt: new Date().toISOString(), actor: state.profileName, bags: task.kind === 'Pickup' ? action.bags : order.bagCount, garments: task.kind === 'Pickup' ? action.garments : 0, photo: task.kind === 'Pickup' ? action.photo : '', notes: action.notes.trim() }
    const confirmation = action.type === 'crmCustomerHandover' ? 'Customer handover confirmed' : 'Customer OTP verified'
    const detail = task.kind === 'Pickup' ? confirmation + '; ' + action.garments + ' garments, ' + action.bags + ' bags. Awaiting branch handover.' : confirmation + '. Finish the delivery after reviewing collections.'
    const next = replaceOrder(state, { ...order, history: [...order.history, event('Customer handover verified', detail)] })
    return done({ ...next, deliveries: next.deliveries.map(row => row.id === task.id ? { ...row, handover, history: [...row.history, event('Customer handover verified', detail)] } : row) }, task.id, action.type === 'crmCustomerHandover' ? 'Customer handover confirmed.' : 'Demo customer handover recorded. OTP is not retained.')
  }
  if (task.handover && ['fail', 'cancel'].includes(action.action)) return error('Customer handover is verified. Complete the forward handover instead of cancelling it.')
  let orderStatus = order.status,
    taskStatus: DeliveryTask['status'] = task.status
  if (action.action === 'start') {
    if (task.status !== 'Scheduled' || task.date > dayKey())
      return error('Only a scheduled task dated today or earlier can start.')
    if (task.kind === 'Delivery' && order.status !== 'Ready')
      return error('The order must be ready before the delivery route starts.')
    taskStatus = 'On route'
    if (task.kind === 'Delivery') orderStatus = 'Out for delivery'
  } else if (action.action === 'complete') {
    if (!task.handover) return error('Verify the customer OTP handover before completing this task.')
    if (task.kind === 'Pickup' && !action.branchReceived) return error('Confirm receipt of the pickup bags at the branch.')
    if (task.status !== 'On route')
      return error('Start the task before completing it.')
    if (task.kind === 'Delivery' && orderDue(order) > 0 && !action.allowDue)
      return error(
        'Collect the balance or explicitly acknowledge completion with dues outstanding.',
      )
    taskStatus = 'Completed'
    orderStatus = task.kind === 'Pickup' ? 'In progress' : 'Delivered'
  } else {
    if (action.reason.trim().length < 3)
      return error('Add a reason for this action.')
    taskStatus = action.action === 'fail' ? 'Failed' : 'Cancelled'
    if (task.kind === 'Delivery' && order.status === 'Out for delivery')
      orderStatus = 'Ready'
  }
  const note = `${task.kind}: ${taskStatus.toLowerCase()}. ${action.reason.trim()}`
  const next = replaceOrder(state, {
    ...order,
    status: orderStatus,
    history: [...order.history, event('Delivery operations update', note)],
  })
  return done(
    {
      ...next,
      deliveries: next.deliveries.map((row) =>
        row.id === task.id
          ? {
              ...row,
              status: taskStatus,
              ...(task.kind === 'Pickup' && taskStatus === 'Completed' ? { branchReceivedAt: new Date().toISOString() } : {}),
              history: [...row.history, event(taskStatus, note)],
            }
          : row,
      ),
    },
    task.id,
    'Demo task updated. Tracking and rider workload are synchronized.',
  )
}
