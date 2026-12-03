import { RiderCashSettlement } from '../branch/CollectionWorkflows'
import { useState } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { displayDate, money } from '@/utils/date'
import type { AdminOrder, Payment } from '@/types/admin'
import { useCrm } from '../context/CrmContext'
import { inPeriod, matchesSearch } from '../utils/filters'
import { CrmPanel, CrmBadge, CrmTable } from '../components/CrmPrimitives'
import { useCrmOperations } from '../operations/context/CrmOperationsProvider'
import { useCrmAccess } from '../access/CrmAccessContext'
import '../styles/crm-operations-cards.css'
import { CrmCollectionDialog } from '../components/CrmCollectionDialog'
export function CrmCollectionsPage() {
  const [tab, setTab] = useState('collections')
  return <><div className="crm-queue-tools"><div className="crm-tabs" role="group" aria-label="Branch collections"><button type="button" aria-pressed={tab === 'collections'} onClick={() => setTab('collections')}>Collections</button><button type="button" aria-pressed={tab === 'cash'} onClick={() => setTab('cash')}>Rider cash settlement</button></div></div>{tab === 'cash' ? <RiderCashSettlement /> : <CollectionsDesk />}</>
}
function CollectionsDesk() {
  const admin = useAdmin(), crm = useCrm(), operations = useCrmOperations(), access = useCrmAccess(), [mode, setMode] = useState<'pending' | 'receipts'>('pending'), [selected, setSelected] = useState<string | null>(null), [method, setMethod] = useState('all')
  const orders = admin.state.orders.filter(order => orderDue(order) > 0 && (admin.branchId === 'all' || order.branchId === admin.branchId) && inPeriod(order.createdAt, crm.from, crm.date) && matchesSearch(crm.search, order.id, order.snapshot.customer, order.snapshot.phone, order.serviceName)).sort((a, b) => orderDue(b) - orderDue(a))
  const receipts = admin.state.payments.filter(payment => payment.status === 'Succeeded' && payment.purpose === 'Order' && (admin.branchId === 'all' || payment.branchId === admin.branchId) && inPeriod(payment.createdAt, crm.from, crm.date) && (method === 'all' || method === payment.method) && matchesSearch(crm.search, payment.id, payment.orderId, payment.reference, admin.state.customers.find(customer => customer.id === payment.customerId)?.name ?? '', admin.state.orders.find(order => order.id === payment.orderId)?.serviceName ?? '')).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const order = admin.state.orders.find(row => row.id === selected)
  return <><div className="crm-collection-summary"><div><span>Pending collections</span><strong>{money(orders.reduce((sum, row) => sum + orderDue(row), 0))}</strong><small>{orders.length} orders created in the selected period</small></div><div><span>Receipts recorded</span><strong>{money(receipts.filter(row => row.method !== 'Wallet').reduce((sum, row) => sum + row.amount, 0))}</strong><small>Gross order receipts · excludes wallet and refunds{method !== 'all' ? ` · ${method}` : ''}</small></div><div><span>Rider receipts reconciled</span><strong>{money(receipts.filter(row => operations.receipts[row.id]?.routeId && operations.receipts[row.id]?.reconciledAt).reduce((sum, row) => sum + row.amount, 0))}</strong><small>Verified existing receipts · no duplicate payments</small></div></div>
    <CrmPanel title="Collections desk" subtitle="Outstanding balances by order creation date; receipt history by payment date. No live money movement.">
      <div className="crm-queue-tools"><div className="crm-tabs" role="group" aria-label="Collection view"><button type="button" aria-pressed={mode === 'pending'} onClick={() => setMode('pending')}>Pending balances</button><button type="button" aria-pressed={mode === 'receipts'} onClick={() => setMode('receipts')}>Receipt history</button></div>{mode === 'receipts' && <label className="crm-sort"><span className="sr-only">Receipt payment method</span><select value={method} onChange={event => setMethod(event.target.value)}><option value="all">All methods</option>{['Cash', 'UPI', 'Card', 'Bank transfer', 'Wallet'].map(value => <option key={value}>{value}</option>)}</select></label>}</div>
      {mode === 'pending' ? <CrmTable<AdminOrder> key={`due-${crm.search}-${crm.from}-${crm.date}-${admin.branchId}`} label="CRM pending collections" rows={orders} columns={[
        { key: 'order', label: 'Order', render: row => <span className="crm-cell-stack"><strong>{row.id}</strong><small>{row.snapshot.branch}</small></span> },
        { key: 'customer', label: 'Customer', render: row => <span className="crm-cell-stack"><strong>{row.snapshot.customer}</strong><small>{row.snapshot.phone}</small></span> },
        { key: 'total', label: 'Order total', render: row => money(row.total) },
        { key: 'due', label: 'Balance due', render: row => <strong className="crm-amount has-due">{money(orderDue(row))}</strong> },
        { key: 'status', label: 'Order status', render: row => <CrmBadge status={row.status} /> },
        { key: 'action', label: 'Action', render: row => <button type="button" className="crm-text-button" onClick={() => setSelected(row.id)}>Record collection</button> },
      ]} /> : <CrmTable<Payment> key={`receipts-${method}-${crm.search}-${crm.from}-${crm.date}-${admin.branchId}`} label="CRM receipt history" rows={receipts} columns={[
        { key: 'receipt', label: 'Receipt', render: row => <span className="crm-cell-stack"><strong>{row.id}</strong><small>{displayDate(row.createdAt)}</small></span> },
        { key: 'order', label: 'Order / customer', render: row => <span className="crm-cell-stack"><strong>{row.orderId}</strong><small>{admin.state.customers.find(customer => customer.id === row.customerId)?.name}</small></span> },
        { key: 'method', label: 'Method', render: row => row.method },
        { key: 'amount', label: 'Amount', render: row => <strong className="crm-amount">{money(row.amount)}</strong> },
        { key: 'rider', label: 'Collected by', render: row => { const receipt = operations.receipts[row.id]; return receipt?.riderId ? <span className="crm-cell-stack"><strong>{admin.state.agents.find(agent => agent.id === receipt.riderId)?.name ?? receipt.riderId}</strong><small>{receipt.routeId}</small></span> : 'Counter / not attributed' } },
        { key: 'reference', label: 'Reference', render: row => row.reference },
        { key: 'reconciled', label: 'Reconciliation', render: row => { const receipt = operations.receipts[row.id]; return receipt?.routeId ? <span className="crm-cell-stack"><span className={`crm-ops-status ${receipt.reconciledAt ? 'is-reconciled' : 'is-pending'}`}>{receipt.reconciledAt ? 'Reconciled' : 'To reconcile'}</span>{!receipt.reconciledAt && access.can('payments', 'manage') && <button className="crm-text-button" type="button" onClick={() => { const error = operations.reconcile(row.id); if (error) admin.notify(error) }}>Reconcile receipt</button>}</span> : '—' } },
        { key: 'status', label: 'Status', render: row => <CrmBadge status={row.status} /> },
      ]} />}
    </CrmPanel>{order && <CrmCollectionDialog order={order} onClose={() => setSelected(null)} />}</>
}
