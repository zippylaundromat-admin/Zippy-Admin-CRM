import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { WalletEntry } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import {
  PageHeading,
  Panel,
  MetricCard,
  SearchBox,
  StatusBadge,
  EmptyState,
} from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { Button } from '@/components/ui/Button'
import { WalletActionDialog } from '../components/WalletActionDialog'
import { displayDate, money } from '@/utils/date'
import { roundMoney } from '@/features/orders/utils/orderPricing'
import { exportCsv } from '@/utils/exportCsv'
export function WalletDetailPage() {
  const { id } = useParams<'id'>(),
    admin = useAdmin(),
    customer = admin.state.customers.find((row) => row.id === id),
    [query, setQuery] = useState(''),
    [kind, setKind] = useState('All'),
    [modal, setModal] = useState<'topup' | 'adjustment' | null>(null)
  if (!customer)
    return (
      <EmptyState
        as="h1"
        title="This wallet isn’t here."
        action={<AdminBackButton to="/wallet">Back to wallets</AdminBackButton>}
      />
    )
  const entries = admin.state.ledger
    .filter((row) => row.customerId === customer.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  let balance = 0
  const withBalance = entries.map((row) => {
    balance = roundMoney(balance + row.amount)
    return { ...row, balance }
  })
  const rows = [...withBalance]
    .reverse()
    .filter(
      (row) =>
        `${row.reference} ${row.orderId} ${row.note} ${row.id}`
          .toLowerCase()
          .includes(query.trim().toLowerCase()) &&
        (kind === 'All' || row.kind === kind),
    )
  const columns: Column<WalletEntry & { balance: number }>[] = [
    {
      key: 'id',
      label: 'Entry',
      render: (row) => (
        <span className="admin-cell-stack">
          <strong>{row.id}</strong>
          <small>{displayDate(row.createdAt)}</small>
        </span>
      ),
    },
    {
      key: 'kind',
      label: 'Type',
      render: (row) => <StatusBadge status={row.kind} />,
    },
    {
      key: 'reference',
      label: 'Reference / note',
      render: (row) => (
        <span className="admin-cell-stack">
          <strong>{row.reference}</strong>
          <small>{row.note}</small>
          {row.orderId && (
            <Link to={`/orders/${row.orderId}`} className="admin-text-button">
              {row.orderId}
            </Link>
          )}
        </span>
      ),
    },
    {
      key: 'amount',
      label: 'Credit / debit',
      render: (row) => (
        <strong className={row.amount >= 0 ? 'ops-credit' : 'admin-amount-due'}>
          {row.amount >= 0 ? '+' : '−'}
          {money(Math.abs(row.amount))}
        </strong>
      ),
    },
    {
      key: 'balance',
      label: 'Running balance',
      render: (row) => money(row.balance),
    },
  ]
  return (
    <>
      <AdminBackButton to="/wallet">
        Back to wallets
      </AdminBackButton>
      <PageHeading
        eyebrow={`${customer.id} · CUSTOMER-WIDE WALLET`}
        title={`${customer.name}’s wallet.`}
        description="This ledger includes every branch to keep the running balance complete."
        actions={
          <>
            <Button variant="secondary" onClick={() => setModal('adjustment')}>
              Adjustment
            </Button>
            <Button onClick={() => setModal('topup')}>Top up wallet</Button>
          </>
        }
      />
      <div className="admin-metrics four-metrics">
        <MetricCard
          label="Available balance"
          value={money(customer.wallet)}
          note="Reconciled to all ledger entries"
          icon="wallet"
          tone="pink"
        />
        <MetricCard
          label="Total credits"
          value={money(
            entries
              .filter((row) => row.amount > 0)
              .reduce((sum, row) => sum + row.amount, 0),
          )}
          note="Includes opening balance and refunds"
          icon="plus"
          tone="green"
        />
        <MetricCard
          label="Total debits"
          value={money(
            -entries
              .filter((row) => row.amount < 0)
              .reduce((sum, row) => sum + row.amount, 0),
          )}
          note="Orders and administrative debits"
          icon="receipt"
        />
        <MetricCard
          label="Ledger entries"
          value={entries.length}
          note="Every movement retains a reference"
          icon="list"
        />
      </div>
      <Panel
        title="Wallet ledger"
        description="Running balances are calculated before applying your display filters."
        action={
          <Button
            variant="secondary"
            onClick={() =>
              exportCsv(
                'zippy-wallet-ledger.csv',
                [
                  'Entry',
                  'Date',
                  'Kind',
                  'Signed amount INR',
                  'Running balance INR',
                  'Reference',
                  'Note',
                ],
                rows.map((row) => [
                  row.id,
                  row.createdAt,
                  row.kind,
                  row.amount,
                  row.balance,
                  row.reference,
                  row.note,
                ]),
              )
            }
          >
            Export matching entries
          </Button>
        }
      >
        <div className="admin-toolbar">
          <SearchBox
            value={query}
            onChange={setQuery}
            label="Search wallet ledger"
            placeholder="Reference, order or note…"
          />
          <select
            aria-label="Filter ledger type"
            value={kind}
            onChange={(event) => setKind(event.target.value)}
          >
            {[
              'All',
              'Opening balance',
              'Top-up',
              'Order payment',
              'Refund',
              'Adjustment',
            ].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
          <Link className="admin-text-button" to={`/customers/${customer.id}`}>
            Customer profile
          </Link>
        </div>
        <DataTable
          rows={rows}
          columns={columns}
          label={`${customer.name} wallet ledger`}
        />
      </Panel>
      {modal && (
        <WalletActionDialog
          customerId={customer.id}
          kind={modal}
          onClose={() => setModal(null)}
        />
      )}
    </>
  )
}
