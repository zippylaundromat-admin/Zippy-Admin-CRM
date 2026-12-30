import { AdminSkeleton } from '@/components/admin/Primitives'
import { adminText } from '@/components/admin/adminText'
import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import {
  PageHeading,
  Panel,
  StatusBadge,
  EmptyState,
} from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { BrandLockup } from '@/components/ui/BrandLockup'
import { AdminOrderPaymentDialog } from '@/features/orders/components/AdminOrderPaymentDialog'
import { useCrmFinance } from '@/features/crm/payments/data/useCrmFinance'
import { issueCrmInvoice, readCrmIssuedInvoice, type CrmIssuedInvoice } from '@/features/crm/billing/data/crmInvoiceRepository'
import { downloadCrmInvoicePdf } from '@/features/crm/billing/data/crmInvoicePdf'
import { readableReference } from '@/features/crm/utils/references'
import { registerAdminRefresh } from '@/features/admin/context/adminRefreshRegistry'
import { orderDue, invoiceStatus } from '@/features/orders/utils/orderPricing'
import { money, displayDate } from '@/utils/date'
export function InvoicePage() {
  const { id } = useParams<'id'>(),
    admin = useAdmin(),
    order = admin.state.orders.find((row) => row.id === id)
  const finance = useCrmFinance()
  const [pay, setPay] = useState(false)
  const [invoice, setInvoice] = useState<CrmIssuedInvoice | null>(null)
  const [loading, setLoading] = useState(true), [issuing, setIssuing] = useState(false), [downloading, setDownloading] = useState(false), [error, setError] = useState('')
  const [issueRequestId] = useState(() => crypto.randomUUID())
  useEffect(() => {
    if (!order?.backendId) { setLoading(false); return }
    let active = true
    setLoading(true)
    void readCrmIssuedInvoice(order.backendId).then(value => { if (active) { setInvoice(value); setError('') } }).catch(problem => { if (active) setError(problem instanceof Error ? problem.message : 'Unable to load invoice.') }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [order?.backendId, order?.invoiceIssued])
  useEffect(() => registerAdminRefresh(async () => { const payment = await finance.refresh(); if (order?.backendId) setInvoice(await readCrmIssuedInvoice(order.backendId)); return payment }), [finance.refresh, order?.backendId])
  async function issue() {
    if (!order || issuing) return
    setIssuing(true); setError('')
    try {
      await issueCrmInvoice(order, issueRequestId)
      await admin.refreshOrders()
      if (order.backendId) setInvoice(await readCrmIssuedInvoice(order.backendId))
      admin.notify('Invoice issued.')
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to issue invoice. Refresh and retry.') }
    finally { setIssuing(false) }
  }
  async function download() {
    if (!order || !invoice || downloading) return
    setDownloading(true); setError('')
    try { await downloadCrmInvoicePdf(order, invoice) }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to download invoice PDF.') }
    finally { setDownloading(false) }
  }
  if (!order && admin.ordersLoading) return <Panel title="Invoice details"><AdminSkeleton variant="detail" rows={6} /></Panel>
  if (!order)
    return (
      <EmptyState
        as="h1"
        title="This invoice isn’t here."
        action={<AdminBackButton to="/billing">Back to billing</AdminBackButton>}
      />
    )
  const payments = finance.payments.filter(
      (row) => row.orderId === order.backendId && row.branchId === order.branchId,
    ),
    refunds = finance.refunds.filter((row) => row.orderId === order.backendId && row.branchId === order.branchId)
  const lines = invoice?.lines.map(line => ({ itemId: line.id, name: line.description, code: line.code, quantity: line.quantity, unit: line.unit, rate: line.rate, amount: line.amount })) ?? order.lines
  return (
    <>
      <AdminBackButton to="/billing">
        Back to billing
      </AdminBackButton>
      <PageHeading
        eyebrow="BILLING & PAYMENT RECORD"
        title={invoice?.documentNumber || order.invoiceNumber || `Draft · ${order.id}`}
        description={`${order.snapshot.customer} · ${order.snapshot.branch}`}
        actions={
          <>
            <Link className="ops-secondary-button" to={`/orders/${order.id}`}>
              View order
            </Link>
            <Button variant="secondary" disabled={!invoice || order.status === 'Cancelled' || downloading} onClick={() => void download()}>{downloading ? 'Preparing PDF…' : 'Download PDF'}</Button>
            <Button variant="secondary" disabled={!invoice || order.status === 'Cancelled'} onClick={() => window.print()}>Print</Button>
            {!order.invoiceIssued && order.status !== 'Cancelled' && (
              <Button
                onClick={() => {
                  void issue()
                }}
                disabled={issuing || loading}
              >
                {issuing ? 'Issuing…' : 'Issue invoice'}
              </Button>
            )}
            {orderDue(order) > 0 && (
              <Button onClick={() => setPay(true)}>Record payment</Button>
            )}
          </>
        }
      />
      {error && <p role="alert" className="admin-form-error">{error}</p>}
      {loading && <AdminSkeleton variant="detail" />}
      <article
        className="ops-invoice ops-print-sheet"
        data-invoice-status={invoiceStatus(order)}
        data-balance={orderDue(order) > 0 ? 'due' : 'settled'}
        aria-label={`Invoice ${invoice?.documentNumber || order.invoiceNumber || order.id}`}
      >
        <header className="ops-invoice-header">
          <div>
            <BrandLockup />
            <p>
              {invoice?.seller.name || order.snapshot.branch}
              <br />
              {invoice?.seller.address || order.snapshot.branchAddress}
            </p>
          </div>
          <div>
            <span className="ops-invoice-kicker">ZIPPY LAUNDRY · BILLING</span>
            <h2>Invoice</h2>
            <p className="ops-invoice-number">{adminText(invoice?.documentNumber || order.invoiceNumber || `Draft · ${order.id}`)}</p>
            <StatusBadge status={invoiceStatus(order)} />
          </div>
        </header>
        <div className="ops-invoice-meta">
          <div>
            <small>Billed to</small>
            <strong>{invoice?.buyer.name || order.snapshot.customer}</strong>
            <p>
              {order.snapshot.address}
              <br />
              {invoice?.buyer.phone || order.snapshot.phone}
            </p>
          </div>
          <div>
            <small>Order details</small>
            <strong>{order.id}</strong>
            <p>
              Created {displayDate(order.createdAt)}
              <br />
              {order.invoiceIssued && (
                <>
                  Issued{' '}
                  {displayDate(invoice?.issuedAt ?? order.createdAt)}
                  <br />
                </>
              )}
              Due {displayDate(order.dueDate)}
              <br />
              {order.mode}
            </p>
          </div>
        </div>
        <div
          className="admin-table-scroll"
          tabIndex={0}
          role="region"
          aria-label="Invoice line items"
        >
          <table className="admin-table ops-invoice-table" role="table">
            <caption className="sr-only">Invoice services, quantities, rates and amounts</caption>
            <thead role="rowgroup">
              <tr role="row">
                <th scope="col" role="columnheader">Service / item</th>
                <th scope="col" role="columnheader">Quantity</th>
                <th scope="col" role="columnheader">Rate</th>
                <th scope="col" role="columnheader">Amount</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              {lines.map((line) => (
                <tr key={line.itemId} role="row">
                  <td role="cell" data-label="Service / item">
                    <strong>{line.name}</strong>
                    <small className="ops-table-subtext">{line.code}</small>
                  </td>
                  <td role="cell" data-label="Quantity">
                    {line.quantity} {line.unit}
                  </td>
                  <td role="cell" data-label="Rate">{money(line.rate)}</td>
                  <td role="cell" data-label="Amount">{money(line.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="ops-totals ops-invoice-totals">
          <div>
            <dt>{invoice ? 'Subtotal including charges' : 'Service subtotal'}</dt>
            <dd>{money(invoice?.subtotal ?? order.subtotal)}</dd>
          </div>
          <div>
            <dt>
              Discount{order.discountReason ? ` · ${order.discountReason}` : ''}
            </dt>
            <dd>−{money(invoice?.discount ?? order.discount)}</dd>
          </div>
          {!invoice && <div>
            <dt>Additional charges</dt>
            <dd>{money(order.extraCharge)}</dd>
          </div>}
          <div>
            <dt>Tax</dt>
            <dd>{money(invoice?.tax ?? order.tax ?? 0)}</dd>
          </div>
          <div className="ops-grand-total">
            <dt>Invoice total</dt>
            <dd>{money(invoice?.total ?? order.total)}</dd>
          </div>
          <div>
            <dt>Paid (gross)</dt>
            <dd>{money(order.paid)}</dd>
          </div>
          <div>
            <dt>Refunds recorded</dt>
            <dd>{money(order.refunded)}</dd>
          </div>
          <div className="ops-balance-total">
            <dt>Balance due</dt>
            <dd>{money(orderDue(order))}</dd>
          </div>
        </dl>
        <footer className="ops-invoice-footer">
          <p>{invoice?.footerNote || 'Fresh care. Clear records.'}</p>
          {order.status === 'Cancelled'
            ? `VOID · ${order.cancellationReason}. `
            : ''}
          <small className="ops-invoice-disclosure">
            {invoice ? 'Issued invoice from the saved Supabase document.' : 'Draft preview. Issue the invoice to generate the numbered document.'}
          </small>
        </footer>
      </article>
      <Panel
        title="Payment attempts & receipts"
        description="Failed and cancelled attempts never change the invoice balance."
      >
        <div className="ops-payment-list">
          {finance.loading ? <AdminSkeleton variant="detail" /> : payments.length ? (
            payments.map((payment) => (
              <div key={payment.id}>
                <div>
                  <Link to={`/payments/${payment.id}`}>
                    <strong>{readableReference(payment.id, 'PAY')}</strong>
                  </Link>
                  <small>
                    {payment.method} · {displayDate(payment.createdAt)} ·{' '}
                    {payment.reference}
                  </small>
                </div>
                <strong>{money(payment.amount)}</strong>
                <StatusBadge status={payment.status} />
              </div>
            ))
          ) : (
            <p className="ops-muted">No payments have been recorded.</p>
          )}
        </div>
      </Panel>
      <Panel
        title="Refund history"
        description="Wallet refunds are traceable in the customer ledger."
      >
        <div className="ops-payment-list">
          {finance.loading ? <AdminSkeleton variant="detail" /> : refunds.length ? (
            refunds.map((refund) => (
              <div key={refund.id}>
                <div>
                  <strong>
                    {readableReference(refund.id, 'RF')} · {refund.destination}
                  </strong>
                  <small>
                    {refund.reason} · {displayDate(refund.createdAt)}
                  </small>
                </div>
                <strong>{money(refund.amount)}</strong>
                <Link
                  to={`/payments/${refund.paymentId}`}
                  className="admin-text-button"
                >
                  Original payment
                </Link>
              </div>
            ))
          ) : (
            <p className="ops-muted">No refunds recorded.</p>
          )}
        </div>
      </Panel>
      {pay && (
        <AdminOrderPaymentDialog order={order} onClose={() => { setPay(false); void finance.refresh() }} />
      )}
    </>
  )
}
