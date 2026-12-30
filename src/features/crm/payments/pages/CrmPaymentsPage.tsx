import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { displayDate, money } from '@/utils/date'
import { useCrm } from '../../context/CrmContext'
import { useCrmAccess } from '../../access/CrmAccessContext'
import { CrmBadge, CrmPanel, CrmTable } from '../../components/CrmPrimitives'
import { inPeriod, matchesSearch } from '../../utils/filters'
import { useCrmFinance } from '../data/useCrmFinance'
import { readableReference } from '../../utils/references'

export function CrmPaymentsPage() {
  const admin = useAdmin(), crm = useCrm(), access = useCrmAccess(), finance = useCrmFinance()
  const [method, setMethod] = useState('all'), [view, setView] = useState<'payments' | 'refunds'>('payments'), [status, setStatus] = useState('all')
  const orderFor = (id: string) => admin.state.orders.find(order => order.backendId === id || order.id === id)
  const visible = (branchId: string, createdAt: string) => access.canBranch(branchId) && access.can('payments', 'view', branchId) && (admin.branchId === 'all' || branchId === admin.branchId) && inPeriod(createdAt, crm.from, crm.date)
  const payments = finance.payments.filter(row => visible(row.branchId, row.createdAt) && (method === 'all' || row.method === method) && (status === 'all' || row.status === status) && matchesSearch(crm.search, row.id, row.orderId, orderFor(row.orderId)?.id ?? '', row.reference, admin.state.customers.find(customer => customer.id === row.customerId)?.name ?? '')).map(row => ({ ...row, id: readableReference(row.id, 'PAY'), reference: readableReference(row.reference, 'REF') }))
  const refunds = finance.refunds.filter(row => visible(row.branchId, row.createdAt) && matchesSearch(crm.search, row.id, row.orderId, orderFor(row.orderId)?.id ?? '', row.reason)).map(row => ({ ...row, id: readableReference(row.id, 'RF') }))
  const orderLink = (id: string) => { const order = orderFor(id); return order ? <Link className="crm-inline-link" to={`/crm/billing/${order.id}`}>{order.id}</Link> : 'Order record unavailable' }

  return <>
    <div className="crm-queue-tools"><div className="crm-tabs" role="group" aria-label="Payment workspace">
      <button type="button" aria-pressed={view === 'payments'} onClick={() => setView('payments')}>Payments</button>
      <button type="button" aria-pressed={view === 'refunds'} onClick={() => setView('refunds')}>Refund ledger</button>
    </div><button type="button" className="crm-button crm-button-light" disabled={finance.loading} onClick={() => void finance.refresh()}>Refresh</button></div>
    {finance.error && <p className="crm-error" role="alert">{finance.error}</p>}
    {view === 'payments' ? <CrmPanel title="Payment history" subtitle="Branch-authorized Supabase receipts for the selected IST period." action={<Link className="crm-text-button" to="/crm/collections">Record a collection</Link>}>
      <div className="crm-queue-tools"><label className="crm-sort">Method <select value={method} onChange={event => setMethod(event.target.value)}><option value="all">All methods</option>{['Cash', 'UPI', 'Card', 'Bank transfer', 'Wallet'].map(value => <option key={value}>{value}</option>)}</select></label><label className="crm-sort">Status <select value={status} onChange={event => setStatus(event.target.value)}><option value="all">All outcomes</option>{['Pending', 'Succeeded', 'Failed', 'Cancelled'].map(value => <option key={value}>{value}</option>)}</select></label></div>
      <CrmTable key={`${crm.from}-${crm.date}-${crm.search}-${admin.branchId}-${method}-${status}`} label="CRM payment history" rows={payments} loading={finance.loading && !finance.error} columns={[
        { key: 'id', label: 'Receipt', render: row => <span className="crm-cell-stack"><strong>{row.id}</strong><small>{displayDate(row.createdAt)} · {row.purpose}</small></span> },
        { key: 'order', label: 'Order / customer', render: row => <span className="crm-cell-stack">{row.orderId ? orderLink(row.orderId) : 'Wallet top-up'}<small>{admin.state.customers.find(customer => customer.id === row.customerId)?.name ?? 'Customer'}</small></span> },
        { key: 'method', label: 'Method', render: row => row.method },
        { key: 'amount', label: 'Amount', render: row => <strong className="crm-amount">{money(row.amount)}</strong> },
        { key: 'status', label: 'Outcome', render: row => <CrmBadge status={row.status} /> },
        { key: 'reference', label: 'Reference', render: row => row.reference },
      ]} />
    </CrmPanel> : <CrmPanel title="Refund ledger" subtitle="Successful refunds from Supabase remain linked to their original receipts.">
      <CrmTable key={`${crm.from}-${crm.date}-${crm.search}-${admin.branchId}`} label="CRM refund history" rows={refunds} loading={finance.loading && !finance.error} columns={[
        { key: 'id', label: 'Refund', render: row => row.id },
        { key: 'order', label: 'Order', render: row => orderLink(row.orderId) },
        { key: 'amount', label: 'Amount', render: row => <strong className="crm-amount">{money(row.amount)}</strong> },
        { key: 'to', label: 'Destination', render: row => row.destination },
        { key: 'date', label: 'Date', render: row => displayDate(row.createdAt) },
        { key: 'reason', label: 'Reason', render: row => row.reason },
      ]} />
    </CrmPanel>}
  </>
}
