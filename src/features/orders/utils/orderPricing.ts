import type { AdminOrder, CatalogueItem, NewOrderInput } from '@/types/admin'
export const roundMoney = (value: number) =>
  Math.round((value + Number.EPSILON) * 100) / 100
export const orderDue = (order: AdminOrder) =>
  order.status === 'Cancelled'
    ? 0
    : roundMoney(order.balanceDue ?? Math.max(0, order.total - order.paid))
export const refundable = (order: AdminOrder) =>
  roundMoney(Math.max(0, order.paid - order.refunded))
export function invoiceStatus(order: AdminOrder) {
  if (order.status === 'Cancelled') return 'Void'
  if (!order.invoiceIssued) return 'Draft'
  if (
    order.refunded > 0 &&
    order.refunded >= order.total &&
    orderDue(order) === 0
  )
    return 'Refunded'
  if (order.refunded > 0) return 'Partially refunded'
  if (orderDue(order) === 0) return 'Paid'
  return order.paid > 0 ? 'Partially paid' : 'Unpaid'
}
export function priceOrder(input: NewOrderInput, catalogue: CatalogueItem[]) {
  const lines = input.lines.map((line) => {
    const item = catalogue.find((row) => row.id === line.itemId)
    return {
      itemId: line.itemId,
      code: item?.code ?? '',
      name: item?.name ?? 'Select a service',
      unit: item?.unit ?? ('item' as const),
      quantity: line.quantity,
      rate: item?.rate ?? 0,
      amount: roundMoney(
        (item?.rate ?? 0) *
          (Number.isFinite(line.quantity) ? line.quantity : 0),
      ),
    }
  })
  const subtotal = roundMoney(lines.reduce((sum, line) => sum + line.amount, 0))
  const rawDiscount =
    input.discountType === 'percent'
      ? (subtotal * input.discountValue) / 100
      : input.discountValue
  const discount = roundMoney(
    Number.isFinite(rawDiscount)
      ? Math.min(subtotal, Math.max(0, rawDiscount))
      : 0,
  )
  return {
    lines,
    subtotal,
    discount,
    total: roundMoney(
      subtotal -
        discount +
        (Number.isFinite(input.extraCharge) ? input.extraCharge : 0),
    ),
  }
}
export const orderQuantityLabel = (order: AdminOrder) =>
  order.lines.length > 1
    ? `${order.lines.length} service lines`
    : `${order.quantity} ${order.unit}`
