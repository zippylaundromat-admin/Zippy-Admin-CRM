import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { AdminCustomer } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import {
  PageHeading,
  Panel,
  MetricCard,
  SearchBox,
  Avatar,
} from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { WalletActionDialog } from '../components/WalletActionDialog'
import { money } from '@/utils/date'
export function WalletPage() {
  const admin = useAdmin(),
    [query, setQuery] = useState(''),
    [balance, setBalance] = useState('All'),
    [topup, setTopup] = useState<string | null>(null)
  const scoped = admin.state.customers.filter(
    (row) => admin.branchId === 'all' || row.branchId === admin.branchId,
  )
  const rows = scoped.filter(
    (row) =>
      `${row.name} ${row.phone} ${row.id}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (balance === 'All' ||
        (balance === 'Positive' ? row.wallet > 0 : row.wallet === 0)),
  )
  const columns: Column<AdminCustomer>[] = [
    {
      key: 'customer',
      label: 'Customer wallet',
      render: (row) => (
        <Link className="admin-person-cell" to={`/wallet/${row.id}`}>
          <Avatar name={row.name} />
          <span>
            <strong>{row.name}</strong>
            <small>{row.phone}</small>
          </span>
        </Link>
      ),
    },
    {
      key: 'branch',
      label: 'Home branch',
      render: (row) =>
        admin.state.branches.find((branch) => branch.id === row.branchId)?.name,
    },
    {
      key: 'balance',
      label: 'Available balance',
      sortValue: (row) => row.wallet,
      render: (row) => (
        <strong className="ops-credit">{money(row.wallet)}</strong>
      ),
    },
    {
      key: 'entries',
      label: 'Ledger entries',
      render: (row) =>
        admin.state.ledger.filter((entry) => entry.customerId === row.id)
          .length,
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (row) => (
        <div className="admin-row-actions">
          <Link className="admin-text-button" to={`/wallet/${row.id}`}>
            Open ledger
          </Link>
          <button
            type="button"
            className="admin-text-button"
            onClick={() => setTopup(row.id)}
          >
            Top up
          </button>
        </div>
      ),
    },
  ]
  return (
    <>
      <PageHeading
        eyebrow="A TRACEABLE BALANCE, FOR EVERY CUSTOMER"
        title="Customer wallets."
        description="Top-ups, order payments, refunds and adjustments, connected in one ledger."
      />
      <div className="admin-metrics four-metrics">
        <MetricCard
          label="Wallets in view"
          value={scoped.length}
          note="Grouped by the customer’s home branch"
          icon="users"
        />
        <MetricCard
          label="Available balance"
          value={money(scoped.reduce((sum, row) => sum + row.wallet, 0))}
          note="Customer-wide balances, not branch cash"
          icon="wallet"
          tone="pink"
        />
        <MetricCard
          label="Funded wallets"
          value={scoped.filter((row) => row.wallet > 0).length}
          note="Ready for wallet-funded orders"
          icon="checkCircle"
          tone="green"
        />
        <MetricCard
          label="Order wallet payments"
          value={
            admin.state.payments.filter(
              (row) =>
                row.method === 'Wallet' &&
                row.status === 'Succeeded' &&
                scoped.some((customer) => customer.id === row.customerId),
            ).length
          }
          note="Each debit links to a receipt"
          icon="receipt"
        />
      </div>
      <Panel
        title="Wallet directory"
        description="Open a wallet for its full cross-branch ledger and running balance."
      >
        <div className="admin-toolbar">
          <SearchBox
            value={query}
            onChange={setQuery}
            label="Search wallets"
            placeholder="Customer, mobile or ID…"
          />
          <select
            aria-label="Filter wallet balance"
            value={balance}
            onChange={(event) => setBalance(event.target.value)}
          >
            <option>All</option>
            <option>Positive</option>
            <option>Zero</option>
          </select>
        </div>
        <DataTable rows={rows} columns={columns} label="Customer wallets" />
      </Panel>
      {topup && (
        <WalletActionDialog
          customerId={topup}
          kind="topup"
          onClose={() => setTopup(null)}
        />
      )}
    </>
  )
}
