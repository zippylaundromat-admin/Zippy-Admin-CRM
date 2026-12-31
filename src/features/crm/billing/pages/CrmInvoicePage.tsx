import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useCrmAccess } from '../../access/CrmAccessContext'
import { invoiceStatus, orderDue } from '@/features/orders/utils/orderPricing'
import { displayDate, money } from '@/utils/date'
import { CrmBadge, CrmPanel, CrmTable, CrmSkeleton } from '../../components/CrmPrimitives'
import { CrmMissing, CrmRecordHeader } from '../../components/CrmRecordHeader'
import { CrmCollectionsPaymentDialog } from '../../pages/CrmCollectionsPaymentDialog'
import { useCrmFinance } from '../../payments/data/useCrmFinance'
import { issueCrmInvoice, readCrmIssuedInvoice, type CrmIssuedInvoice } from '../data/crmInvoiceRepository'
import { readableReference } from '../../utils/references'
import { downloadCrmInvoicePdf } from '../data/crmInvoicePdf'
export function CrmInvoicePage() {
  const { id } = useParams(), admin = useAdmin(), access = useCrmAccess(), finance = useCrmFinance(), order = admin.state.orders.find(row => row.id === id), [pay, setPay] = useState(false), [error, setError] = useState(''), [issuing, setIssuing] = useState(false), [issuedByRpc, setIssuedByRpc] = useState(false), [downloading, setDownloading] = useState(false), [invoice, setInvoice] = useState<CrmIssuedInvoice | null>(null), [issueRequestId] = useState(() => crypto.randomUUID())
  useEffect(() => {
    let active = true
    if (order?.backendId && order.invoiceIssued) void readCrmIssuedInvoice(order.backendId).then(row => { if (active) { setInvoice(row); if (!row) setError('The issued invoice is not available to this branch.') } }).catch(problem => { if (active) setError(problem instanceof Error ? problem.message : 'Unable to load the issued invoice.') })
    else setInvoice(null)
    return () => { active = false }
  }, [order?.backendId, order?.invoiceIssued])
  if (!order && admin.ordersLoading) return <CrmPanel title="Invoice details"><CrmSkeleton variant="detail" rows={6} /></CrmPanel>
  if (!order) return <CrmMissing label="invoice" back="/crm/billing" />
  const currentOrder = order
  const payments = finance.payments.filter(payment => payment.orderId === (order.backendId ?? order.id)), refunds = finance.refunds.filter(refund => refund.orderId === (order.backendId ?? order.id))
  const documentNumber = invoice?.documentNumber ?? order.invoiceNumber
  const seller = invoice?.seller
  const buyer = invoice?.buyer
  const shownStatus = invoiceStatus(invoice ? { ...order, invoiceIssued: true } : order)
  const lines = invoice?.lines ?? order.lines.map(line => ({ id: line.itemId, description: line.name, code: line.code, quantity: line.quantity, unit: line.unit, rate: line.rate, amount: line.amount }))
  const entries = [...payments.map(payment => ({ id: readableReference(payment.id, 'PAY'), kind: payment.method, date: payment.createdAt, amount: payment.amount, status: payment.status as string, reference: readableReference(payment.reference, 'REF') })), ...refunds.map(refund => ({ id: readableReference(refund.id, 'RF'), kind: `Refund to ${refund.destination}`, date: refund.createdAt, amount: -refund.amount, status: 'Refunded', reference: refund.reason }))]
  async function issue() {
    if (issuing) return
    setError(''); setIssuing(true)
    let issued = false
    try {
      await issueCrmInvoice(currentOrder, issueRequestId)
      issued = true
      setIssuedByRpc(true)
      if (currentOrder.backendId) {
        // Issuance is complete once the RPC returns. Refresh the order first so
        // a delayed invoice read cannot leave an enabled Issue action behind.
        await admin.refreshOrders({ silent: true, orderIds: [currentOrder.backendId] })
        const issued = await readCrmIssuedInvoice(currentOrder.backendId)
        if (issued) setInvoice(issued)
        else setError('The invoice was issued, but its document is not available yet. Refresh to load it.')
      }
    } catch (problem) {
      setError(issued ? 'The invoice was issued, but its document could not be loaded. Refresh this page.' : problem instanceof Error ? problem.message : 'Unable to issue the invoice.')
    } finally { setIssuing(false) }
  }
  async function download() {
    if (!invoice || downloading) return
    setError(''); setDownloading(true)
    try { await downloadCrmInvoicePdf(currentOrder, invoice) }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to download the invoice PDF.') }
    finally { setDownloading(false) }
  }
  return <><CrmRecordHeader title={documentNumber} description={`${order.snapshot.customer} · ${order.snapshot.branch}`} back="/crm/billing" backLabel="Invoice register" actions={<><CrmBadge status={shownStatus} /><Link className="crm-button crm-button-light" to={`/crm/orders/${order.id}`}>View order</Link>{!order.invoiceIssued && !issuedByRpc && order.status !== 'Cancelled' && access.can('billing', 'manage', order.branchId) && <button type="button" className="crm-button crm-button-blue" disabled={issuing} onClick={() => void issue()}>{issuing ? 'Issuing…' : 'Issue invoice'}</button>}<button type="button" className="crm-button crm-button-light" disabled={!invoice || order.status === 'Cancelled' || downloading} onClick={() => void download()}>{downloading ? 'Preparing PDF…' : 'Download PDF'}</button><button type="button" className="crm-button crm-button-light" disabled={!invoice || order.status === 'Cancelled'} onClick={() => window.print()}>Print</button>{orderDue(order) > 0 && access.can('payments', 'manage', order.branchId) && <button type="button" className="crm-button" onClick={() => setPay(true)}>Record payment</button>}</>} />{error && <p className="crm-error" role="alert">{error}</p>}
    <article className="crm-invoice-paper crm-print-document"><header className="crm-invoice-top"><div><strong className="crm-invoice-brand">zippy<span>LAUNDRY</span></strong><p>{seller?.name || order.snapshot.branch}<br />{seller?.address || order.snapshot.branchAddress}{seller?.phone && <><br />{seller.phone}</>}{seller?.gstin && <><br />GSTIN: {seller.gstin}</>}</p></div><div><span>{order.status === 'Cancelled' ? 'VOID INVOICE' : invoice || order.invoiceIssued ? 'INVOICE' : 'DRAFT INVOICE'}</span><h2>{documentNumber}</h2><p>Order {order.id}<br />{invoice ? 'Issued' : 'Created'} {displayDate(invoice?.issuedAt ?? order.createdAt)}<br />Due {displayDate(order.dueDate)}</p></div></header><div className="crm-invoice-parties"><div><span>BILLED TO</span><strong>{buyer?.name || order.snapshot.customer}</strong><p>{buyer?.phone || order.snapshot.phone}<br />{order.snapshot.address}{buyer?.email && <><br />{buyer.email}</>}</p></div><div><span>SERVICE DETAILS</span><strong>{order.mode}</strong><p>{order.bagCount} bags · {order.status}<br />Currency: {invoice?.currency || 'INR'}</p></div></div><div className="crm-table-scroll"><table className="crm-table crm-invoice-table"><caption className="sr-only">Invoice service charges</caption><thead><tr><th>Care service</th><th>Quantity</th><th>Rate</th><th>Amount</th></tr></thead><tbody>{lines.map(line => <tr key={line.id}><td><strong>{line.description}</strong><small>{line.code}</small></td><td>{line.quantity} {line.unit}</td><td>{money(line.rate)}</td><td>{money(line.amount)}</td></tr>)}</tbody></table></div><div className="crm-invoice-bottom"><div><h3>Notes, thoughtfully recorded</h3><p>{order.notes || 'Thank you for choosing thoughtful care.'}</p>{order.discountReason && <p>Discount: {order.discountReason}</p>}</div><dl><div><dt>Subtotal</dt><dd>{money(invoice?.subtotal ?? order.subtotal)}</dd></div><div><dt>Discount</dt><dd>{(invoice?.discount ?? order.discount) > 0 ? `−${money(Math.abs(invoice?.discount ?? order.discount))}` : money(0)}</dd></div><div><dt>{invoice ? 'Tax' : 'Extra charges'}</dt><dd>{money(invoice?.tax ?? order.extraCharge)}</dd></div><div className="is-total"><dt>Total</dt><dd>{money(invoice?.total ?? order.total)}</dd></div><div><dt>Payments recorded</dt><dd>{money(order.paid)}</dd></div><div><dt>Refunded separately</dt><dd>{money(order.refunded)}</dd></div><div className="is-balance"><dt>Balance due</dt><dd>{money(orderDue(order))}</dd></div></dl></div><footer>{invoice?.footerNote && <span className="crm-invoice-footer-note">{invoice.footerNote}</span>}Fresh care. Clear records. · {shownStatus}{order.status === 'Cancelled' ? ' · Order dues void; refunds are tracked separately.' : ''}</footer></article>
    <CrmPanel title="Payment & refund history" subtitle="Branch-authorized Supabase receipts and refunds. Refunds do not reopen order dues." action={<button type="button" className="crm-text-button" disabled={finance.loading} onClick={() => void finance.refresh()}>Refresh</button>}>{finance.error && <p className="crm-error" role="alert">{finance.error}</p>}<CrmTable rows={entries} loading={finance.loading && !finance.error} label="CRM invoice receipts and refunds" columns={[
      { key: 'id', label: 'Receipt / refund', render: row => row.id },
      { key: 'method', label: 'Method / destination', render: row => row.kind },
      { key: 'amount', label: 'Amount', render: row => money(row.amount) },
      { key: 'status', label: 'Status', render: row => <CrmBadge status={row.status} /> },
      { key: 'date', label: 'Recorded', render: row => displayDate(row.date) },
      { key: 'reference', label: 'Reference / reason', render: row => row.reference },
    ]} /></CrmPanel>{pay && <CrmCollectionsPaymentDialog order={order} onClose={() => setPay(false)} onSaved={async () => { const [paymentsRefreshed, ordersRefreshed] = await Promise.all([finance.refresh(), admin.refreshOrders({ silent: true })]); return paymentsRefreshed && ordersRefreshed }} />}</>
}
