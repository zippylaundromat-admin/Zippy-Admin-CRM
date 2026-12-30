import { AdminSkeleton } from '@/components/admin/Primitives'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { AdminCustomer } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { PageHeading, Panel, MetricCard, SearchBox, Avatar } from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { WalletActionDialog } from '../components/WalletActionDialog'
import { useAdminWallet } from '../data/useAdminWallet'
import { money } from '@/utils/date'

type WalletRow = { id: string; customer: AdminCustomer; branchId: string; branchName: string; wallet: number; entries: number }
export function WalletPage() {
  const admin = useAdmin(), wallet = useAdminWallet()
  const [query, setQuery] = useState(''), [balance, setBalance] = useState('All'), [topup, setTopup] = useState<WalletRow | null>(null)
  const accounts: WalletRow[] = admin.state.customers.flatMap(customer => (customer.branchAccounts ?? []).filter(account => admin.branchId === 'all' || account.branchId === admin.branchId).map(account => ({
    id: `${customer.id}:${account.branchId}`, customer, branchId: account.branchId,
    branchName: admin.state.branches.find(branch => branch.id === account.branchId)?.name ?? 'Branch', wallet: account.wallet,
    entries: wallet.entries.filter(entry => entry.customerId === customer.id && entry.branchId === account.branchId).length,
  })))
  const rows = accounts.filter(row => `${row.customer.name} ${row.customer.phone} ${row.branchName} ${row.customer.id}`.toLowerCase().includes(query.trim().toLowerCase()) && (balance === 'All' || (balance === 'Positive' ? row.wallet > 0 : row.wallet === 0)))
  const columns: Column<WalletRow>[] = [
    { key: 'customer', label: 'Customer wallet', render: row => <Link className="admin-person-cell" to={`/wallet/${row.customer.id}?branch=${row.branchId}`}><Avatar name={row.customer.name} /><span><strong>{row.customer.name}</strong><small>{row.customer.phone}</small></span></Link> },
    { key: 'branch', label: 'Branch', render: row => row.branchName },
    { key: 'balance', label: 'Available balance', sortValue: row => row.wallet, render: row => <strong className="ops-credit">{money(row.wallet)}</strong> },
    { key: 'entries', label: 'Ledger entries', render: row => wallet.loading ? <span className="admin-skeleton-bar short" role="status" aria-label="Loading ledger entries" /> : row.entries },
    { key: 'actions', label: 'Actions', render: row => <div className="admin-row-actions"><Link className="admin-text-button" to={`/wallet/${row.customer.id}?branch=${row.branchId}`}>Open ledger</Link>{row.customer.status === 'Active' && <button type="button" className="admin-text-button" onClick={() => setTopup(row)}>Top up</button>}</div> },
  ]
  return <>
    <PageHeading eyebrow="BRANCH WALLET LEDGER" title="Wallets" description="Live customer balances, receipts and adjustments by branch." />
    <div className="admin-metrics four-metrics">
      <MetricCard label="Wallets in view" value={admin.ordersLoading ? 'Loading…' : accounts.length} note="Active branch relationships" icon="users" />
      <MetricCard label="Available balance" value={admin.ordersLoading ? 'Loading…' : money(accounts.reduce((sum, row) => sum + row.wallet, 0))} note="Branch wallet balances" icon="wallet" tone="pink" />
      <MetricCard label="Funded wallets" value={admin.ordersLoading ? 'Loading…' : accounts.filter(row => row.wallet > 0).length} note="Available for wallet payments" icon="checkCircle" tone="green" />
      <MetricCard label="Ledger entries" value={wallet.loading ? 'Loading…' : wallet.entries.filter(entry => admin.branchId === 'all' || entry.branchId === admin.branchId).length} note="Supabase wallet movements" icon="receipt" />
    </div>
    <Panel title="Wallet directory" description="Open a branch wallet to review its full ledger.">
      <div className="admin-toolbar"><SearchBox value={query} onChange={setQuery} label="Search wallets" placeholder="Customer, mobile or branch…" /><select aria-label="Filter wallet balance" value={balance} onChange={event => setBalance(event.target.value)}><option>All</option><option>Positive</option><option>Zero</option></select></div>
      {(wallet.error || admin.customersError) && <p role="alert" className="admin-form-error">{wallet.error || admin.customersError}</p>}
      {admin.ordersLoading || wallet.loading ? <AdminSkeleton variant="table" /> : <DataTable key={`${admin.branchId}-${query}-${balance}`} rows={rows} columns={columns} label="Customer wallets" />}
    </Panel>
    {topup && <WalletActionDialog customerId={topup.customer.id} initialBranch={topup.branchId} kind="topup" onClose={() => setTopup(null)} onSaved={wallet.refresh} />}
  </>
}
