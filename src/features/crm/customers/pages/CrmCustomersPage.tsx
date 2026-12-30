import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import type { AdminCustomer } from '@/types/admin'
import { money } from '@/utils/date'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { useCrm } from '../../context/CrmContext'
import { useCrmAccess } from '../../access/CrmAccessContext'
import { LinkVerifiedCustomer } from '@/features/customers/components/LinkVerifiedCustomer'
import { matchesSearch } from '../../utils/filters'
import { CrmBadge, CrmPanel, CrmTable } from '../../components/CrmPrimitives'
export function CrmCustomersPage() {
  const admin = useAdmin(), crm = useCrm(), access = useCrmAccess(), [status, setStatus] = useState('all'), [segment, setSegment] = useState('all')
  const linkBranches = admin.state.branches.filter(branch => branch.status === 'Active' && access.can('customers', 'manage', branch.id) && (admin.branchId === 'all' || admin.branchId === branch.id))
  const rows = admin.state.customers.filter(customer => {
    const branchName = admin.state.branches.find(branch => branch.id === customer.branchId)?.name ?? ''
    return (admin.branchId === 'all' || customer.branchId === admin.branchId) &&
      (status === 'all' || customer.status === status) &&
      (segment === 'all' || customer.segment === segment) &&
      matchesSearch(crm.search, customer.name, customer.email, customer.phone, customer.phoneE164 ?? '', customer.id, branchName)
  }).sort((a, b) => a.name.localeCompare(b.name))
  return <CrmPanel title="Every connection, thoughtfully kept" subtitle="Customer directory across all joining dates. Search by name, mobile, email, customer ID or home branch."><div className="crm-queue-tools"><div className="crm-tabs" role="group" aria-label="Customer status">{['all', 'Active', 'Inactive'].map(value => <button key={value} type="button" aria-pressed={status === value} onClick={() => setStatus(value)}>{value === 'all' ? 'All customers' : value}</button>)}</div><label className="crm-sort"><span className="sr-only">Customer type</span><select value={segment} onChange={event => setSegment(event.target.value)}><option value="all">All types</option><option>Regular</option><option>VIP</option><option>Corporate</option></select></label></div>{linkBranches.length > 0 && <div className="crm-panel-body"><LinkVerifiedCustomer branches={linkBranches} onLinked={async () => { await admin.refreshOrders() }} /></div>}{admin.customersError && !admin.ordersLoading && <p className="crm-panel-body" role="alert">{admin.customersError} <button type="button" className="crm-text-button" onClick={() => void admin.refreshOrders()}>Retry</button></p>}{!admin.customersError && <CrmTable<AdminCustomer> loading={admin.ordersLoading} rows={rows} label="CRM customer directory" key={`${crm.search}-${status}-${segment}-${admin.branchId}`} columns={[
    { key: 'name', label: 'Customer', render: customer => <Link className="crm-order-link" to={`/crm/customers/${customer.id}`}><strong>{customer.name}</strong><small>{customer.id} · {customer.email}</small></Link> },
    { key: 'phone', label: 'Mobile', render: customer => <a className="crm-text-button" href={`tel:${customer.phoneE164 ?? `+91${customer.phone}`}`}>{customer.phone}</a> },
    { key: 'type', label: 'Relationship', render: customer => <CrmBadge status={customer.segment} /> },
    { key: 'branch', label: 'Home branch', render: customer => admin.state.branches.find(branch => branch.id === customer.branchId)?.name },
    { key: 'due', label: 'Outstanding', render: customer => <strong className="crm-amount has-due">{money(customer.outstanding ?? admin.state.orders.filter(order => order.customerId === customer.id).reduce((sum, order) => sum + orderDue(order), 0))}</strong> },
    { key: 'status', label: 'Status', render: customer => <CrmBadge status={customer.status} /> },
    { key: 'action', label: 'Next step', render: customer => <Link className="crm-text-button" to={`/crm/customers/${customer.id}`}>View profile</Link> },
  ]} />}</CrmPanel>
}
