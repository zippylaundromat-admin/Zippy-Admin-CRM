import { getSupabaseClient } from '@/lib/supabase/client'
import type { AdminOrder } from '@/types/admin'

export interface CrmIssuedInvoice {
  documentNumber: string
  issuedAt: string
  currency: string
  seller: { name: string; address: string; phone: string; gstin: string }
  buyer: { name: string; phone: string; email: string }
  footerNote: string
  subtotal: number
  discount: number
  tax: number
  total: number
  lines: { id: string; description: string; code: string; quantity: number; unit: string; rate: number; amount: number }[]
}

/** Read the immutable issued document under the existing invoice SELECT policy. */
export async function readCrmIssuedInvoice(orderId: string): Promise<CrmIssuedInvoice | null> {
  const { data, error } = await getSupabaseClient().from('invoices')
    .select('id,document_number,issued_at,currency,seller_snapshot,buyer_snapshot,document_footer_snapshot,subtotal_paise,discount_paise,tax_paise,total_paise,lines_snapshot')
    .eq('order_id', orderId).eq('document_type', 'invoice').eq('status', 'issued')
    .order('revision', { ascending: false }).limit(1).maybeSingle()
  if (error) throw error
  if (!data) return null
  const lines = Array.isArray(data.lines_snapshot) ? data.lines_snapshot as Record<string, unknown>[] : []
  const seller = data.seller_snapshot && typeof data.seller_snapshot === 'object' ? data.seller_snapshot as Record<string, unknown> : {}
  const buyer = data.buyer_snapshot && typeof data.buyer_snapshot === 'object' ? data.buyer_snapshot as Record<string, unknown> : {}
  return {
    documentNumber: data.document_number ?? '', issuedAt: data.issued_at ?? '', subtotal: Number(data.subtotal_paise) / 100,
    currency: data.currency ?? 'INR',
    seller: { name: String(seller['name'] ?? ''), address: String(seller['address'] ?? ''), phone: String(seller['phone_e164'] ?? ''), gstin: String(seller['gstin'] ?? '') },
    buyer: { name: String(buyer['full_name'] ?? ''), phone: String(buyer['phone_e164'] ?? ''), email: String(buyer['email'] ?? '') },
    footerNote: data.document_footer_snapshot ?? '',
    discount: Number(data.discount_paise) / 100, tax: Number(data.tax_paise) / 100,
    total: Number(data.total_paise) / 100,
    lines: lines.map((line: Record<string, unknown>, index: number) => ({
      id: String(line['order_item_id'] ?? index), description: String(line['description'] ?? 'Service'), code: String(line['code'] ?? ''),
      quantity: Number(line['quantity'] ?? 0), unit: String(line['unit'] ?? ''), rate: Number(line['unit_price_paise'] ?? 0) / 100,
      amount: Number(line['amount_paise'] ?? 0) / 100,
    })),
  }
}

/**
 * Issue the real Supabase invoice for a CRM order. The database remains the
 * source of truth for policy, numbering, permissions and idempotency; this
 * function forwards every billable line's current quantity under order RLS.
 */
export async function issueCrmInvoice(order: AdminOrder, requestId: string) {
  if (!order.backendId || order.version == null) {
    throw new Error('Refresh this order before issuing its invoice.')
  }
  const client = getSupabaseClient()
  const { data: items, error: itemsError } = await client.from('order_items')
    .select('id,line_type,actual_quantity,estimated_quantity')
    .eq('order_id', order.backendId).order('id', { ascending: true })
  if (itemsError) throw new Error('Unable to read the billable order items for this branch. Refresh and retry.')
  const quantities = (items ?? []).filter(item => ['service', 'garment', 'add_on', 'packaging', 'adjustment'].includes(item.line_type))
    .map(item => ({ order_item_id: item.id, actual_quantity: Number(item.actual_quantity ?? item.estimated_quantity) }))
  if (!quantities.length || quantities.some(line => !line.order_item_id || !Number.isFinite(line.actual_quantity) || line.actual_quantity <= 0)) {
    throw new Error('This order has no valid billable quantities. Refresh the order and retry.')
  }
  const { data, error } = await client.rpc('finalize_order_invoice', {
    p_request: {
      order_id: order.backendId,
      action: 'issue',
      expected_version: order.version,
      quantities,
      reason: 'CRM invoice issuance',
      invoice_id: null,
    },
    p_request_id: requestId,
  })
  if (error) {
    if (error.message.includes('stale_record_version')) throw new Error('The order changed. Refresh it before issuing the invoice.')
    if (error.message.includes('invoice_already_finalized')) throw new Error('This invoice was already issued. Refresh the order to view it.')
    throw new Error(error.message)
  }
  if (!data || typeof data !== 'object' || typeof (data as { invoice_id?: unknown }).invoice_id !== 'string') {
    throw new Error('The invoice was not confirmed by Supabase.')
  }
  return data as { invoice_id: string; document_number?: string; order_id: string; total_paise?: number; version?: number }
}
