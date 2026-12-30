import { AdminSkeleton } from '@/components/admin/Primitives'
import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { PageHeading, Panel, MetricCard, SearchBox, StatusBadge, EmptyState } from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { Button } from '@/components/ui/Button'
import { WalletActionDialog } from '../components/WalletActionDialog'
import { useAdminWallet } from '../data/useAdminWallet'
import type { WalletEntry } from '@/features/crm/wallet/data/crmWalletRepository'
import { readableReference } from '@/features/crm/utils/references'
import { dayKey, displayDate, money } from '@/utils/date'
import { exportCsv } from '@/utils/exportCsv'

export function WalletDetailPage() {
  const { id } = useParams<'id'>(), admin = useAdmin(), wallet = useAdminWallet()
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState(''), [kind, setKind] = useState('All'), [from, setFrom] = useState(''), [to, setTo] = useState('')
  const [modal, setModal] = useState<'topup' | 'adjustment' | null>(null)
  const customer = admin.state.customers.find(row => row.id === id)
  const accounts = customer?.branchAccounts?.filter(row => admin.branchId === 'all' || row.branchId === admin.branchId) ?? []
  const selectedBranch = params.get('branch')
  const account = accounts.find(row => row.branchId === selectedBranch) ?? accounts[0]
  if (!customer || !account) return admin.ordersLoading ? <AdminSkeleton variant="detail" /> : <EmptyState as="h1" title="This wallet isn’t available in the current branch scope." action={<AdminBackButton to="/wallet">Back to wallets</AdminBackButton>} />
  const entries = wallet.entries.filter(row => row.customerId === customer.id && row.branchId === account.branchId)
  const rows = entries.filter(row => `${row.id} ${row.orderId ?? ''} ${row.note} ${row.reason} ${row.kind}`.toLowerCase().includes(query.trim().toLowerCase()) && (kind === 'All' || row.kind === kind) && (!from || dayKey(new Date(row.createdAt)) >= from) && (!to || dayKey(new Date(row.createdAt)) <= to))
  const kinds = [...new Set(entries.map(row => row.kind))]
  const holds = wallet.holds.filter(row => row.customerId === customer.id && row.branchId === account.branchId).reduce((sum, row) => sum + row.amount, 0)
  const columns: Column<WalletEntry>[] = [
    { key: 'date', label: 'Date', sortValue: row => row.createdAt, render: row => displayDate(row.createdAt) },
    { key: 'type', label: 'Movement', render: row => <StatusBadge status={row.kind} /> },
    { key: 'reference', label: 'Reference / note', render: row => <span className="admin-cell-stack"><strong>{readableReference(row.id, 'WL')}</strong><small>{row.orderId ? `Order ${admin.state.orders.find(order => order.id === row.orderId)?.orderNumber ?? readableReference(row.orderId, 'ZP')} · ` : ''}{row.note || row.reason || 'Wallet movement'}</small></span> },
    { key: 'amount', label: 'Credit / debit', sortValue: row => row.amount, render: row => <strong className={row.amount >= 0 ? 'ops-credit' : 'admin-amount-due'}>{row.amount >= 0 ? '+' : '−'}{money(Math.abs(row.amount))}</strong> },
  ]
  return <>
    <AdminBackButton to="/wallet">Back to wallets</AdminBackButton>
    <PageHeading eyebrow="BRANCH WALLET" title={`${customer.name}’s wallet`} description={admin.state.branches.find(row => row.id === account.branchId)?.name ?? 'Branch'} actions={<><Button variant="secondary" onClick={() => setModal('adjustment')}>Adjustment</Button><Button onClick={() => setModal('topup')}>Cash top-up</Button></>} />
    {accounts.length > 1 && <div className="admin-toolbar"><label className="admin-field">Branch wallet<select value={account.branchId} onChange={event => setParams({ branch: event.target.value })}>{accounts.map(row => <option key={row.branchId} value={row.branchId}>{admin.state.branches.find(branch => branch.id === row.branchId)?.name ?? 'Branch'}</option>)}</select></label></div>}
    <div className="admin-metrics four-metrics">
      <MetricCard label="Available balance" value={admin.ordersLoading ? 'Loading…' : money(account.wallet)} note="After holds and expiry" icon="wallet" tone="pink" />
      <MetricCard label="Total credits" value={wallet.loading ? 'Loading…' : money(entries.filter(row => row.amount > 0).reduce((sum, row) => sum + row.amount, 0))} note="Recorded movements" icon="plus" tone="green" />
      <MetricCard label="Total debits" value={wallet.loading ? 'Loading…' : money(-entries.filter(row => row.amount < 0).reduce((sum, row) => sum + row.amount, 0))} note="Recorded movements" icon="receipt" />
      <MetricCard label="Active holds" value={wallet.loading ? 'Loading…' : money(holds)} note="Reserved for orders" icon="list" />
    </div>
    <Panel title="Wallet ledger" description="Supabase movements for the selected customer and branch." action={<Button variant="secondary" onClick={() => exportCsv('zippy-wallet-ledger.csv', ['Entry', 'Date', 'Type', 'Amount INR', 'Description'], rows.map(row => [row.id, row.createdAt, row.kind, row.amount, row.note || row.reason]))}>Export matching entries</Button>}>
      <div className="admin-toolbar"><SearchBox value={query} onChange={setQuery} label="Search wallet ledger" placeholder="Reference or note…" /><select aria-label="Filter ledger type" value={kind} onChange={event => setKind(event.target.value)}><option>All</option>{kinds.map(value => <option key={value}>{value}</option>)}</select><input type="date" aria-label="From date (IST)" value={from} onChange={event => setFrom(event.target.value)} /><input type="date" aria-label="Through date (IST)" value={to} min={from || undefined} onChange={event => setTo(event.target.value)} /><Link className="admin-text-button" to={`/customers/${customer.id}`}>Customer profile</Link></div>
      {wallet.error && <p role="alert" className="admin-form-error">{wallet.error}</p>}
      {wallet.loading ? <AdminSkeleton variant="detail" /> : <DataTable key={`${account.branchId}-${query}-${kind}-${from}-${to}`} rows={rows} columns={columns} label={`${customer.name} wallet ledger`} />}
    </Panel>
    {modal && <WalletActionDialog customerId={customer.id} initialBranch={account.branchId} kind={modal} onClose={() => setModal(null)} onSaved={wallet.refresh} />}
  </>
}
