import { useState } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useCrm } from '../context/CrmContext'
import { inPeriod, matchesSearch } from '../utils/filters'
import { CrmBadge, CrmPanel, CrmTable } from './CrmPrimitives'
import { CrmOrderDialog } from './CrmOrderDialog'
import { CrmCollectionDialog } from './CrmCollectionDialog'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { displayDate, money } from '@/utils/date'
import type { AdminOrder } from '@/types/admin'
export function CrmOrderQueue({ compact = false }: { compact?: boolean }) {
  const admin = useAdmin(), crm = useCrm(), [status, setStatus] = useState('active'), [sort, setSort] = useState('due'), [selected, setSelected] = useState<string | null>(null), [collection, setCollection] = useState<string | null>(null)
  const rows = admin.state.orders.filter(order => (admin.branchId === 'all' || order.branchId === admin.branchId) && inPeriod(order.createdAt, crm.from, crm.date) && matchesSearch(crm.search, order.id, order.snapshot.customer, order.snapshot.phone, order.serviceName) && (status === 'all' || (status === 'active' ? !['Delivered', 'Cancelled'].includes(order.status) : order.status === status))).sort((a, b) => sort === 'due' ? a.dueDate.localeCompare(b.dueDate) || b.createdAt.localeCompare(a.createdAt) : sort === 'balance' ? orderDue(b) - orderDue(a) : b.createdAt.localeCompare(a.createdAt))
  const order = admin.state.orders.find(row => row.id === selected), paymentOrder = admin.state.orders.find(row => row.id === collection)
  return <><CrmPanel title={compact ? 'Orders that need a little attention' : 'Your branch order book'} subtitle="Orders created in the selected period. Open a record to review its timeline or record a payment." action={<span className="crm-count">{rows.length} orders</span>}>
    <div className="crm-queue-tools"><div className="crm-tabs" role="group" aria-label="Filter order status">{[{ value: 'active', label: 'Active' }, { value: 'Pending', label: 'Pending' }, { value: 'Ready', label: 'Ready' }, ...(!compact ? [{ value: 'Delivered', label: 'Completed' }, { value: 'Cancelled', label: 'Cancelled' }, { value: 'all', label: 'All' }] : [])].map(item => <button type="button" key={item.value} aria-pressed={status === item.value} onClick={() => setStatus(item.value)}>{item.label}</button>)}</div><label className="crm-sort"><span className="sr-only">Sort CRM orders</span><select value={sort} onChange={event => setSort(event.target.value)}><option value="due">Due date first</option><option value="recent">Newest first</option><option value="balance">Highest balance</option></select></label></div>
    <CrmTable<AdminOrder> key={`${status}-${sort}-${crm.search}-${crm.from}-${crm.date}-${admin.branchId}`} rows={rows} label="CRM order work queue" pageSize={5} columns={[
      { key: 'order', label: 'Order & customer', render: row => <button type="button" className="crm-order-link" onClick={() => setSelected(row.id)}><strong>{row.id}</strong><small>{row.snapshot.customer}</small></button> },
      { key: 'care', label: 'Care details', render: row => <span className="crm-cell-stack"><strong>{row.serviceName}</strong><small>{row.snapshot.branch}</small></span> },
      { key: 'due', label: 'Due date', render: row => <span className="crm-cell-stack"><strong>{displayDate(row.dueDate, true)}</strong><small>{row.mode === 'Branch drop-off' ? 'At branch' : 'Doorstep service'}</small></span> },
      { key: 'status', label: 'Progress', render: row => <CrmBadge status={row.status} /> },
      { key: 'amount', label: 'Balance', render: row => <span className={`crm-amount ${orderDue(row) > 0 ? 'has-due' : ''}`}>{orderDue(row) > 0 ? money(orderDue(row)) : 'Settled'}</span> },
      { key: 'action', label: 'Next step', render: row => <button type="button" className="crm-text-button" onClick={() => setSelected(row.id)}>View order <span aria-hidden="true">↗</span></button> },
    ]} />
  </CrmPanel>{order && <CrmOrderDialog order={order} onClose={() => setSelected(null)} onCollect={() => { setSelected(null); setCollection(order.id) }} />}{paymentOrder && <CrmCollectionDialog order={paymentOrder} onClose={() => setCollection(null)} />}</>
}
