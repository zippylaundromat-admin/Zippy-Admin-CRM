import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Payment, Refund } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import {
  PageHeading,
  Panel,
  MetricCard,
  SearchBox,
  StatusBadge,
} from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { Button } from '@/components/ui/Button'
import { netCollections } from '../utils/finance'
import { dayKey, displayDate, money } from '@/utils/date'
import { exportCsv } from '@/utils/exportCsv'
export function PaymentsPage() {
  const admin = useAdmin(),
    [query, setQuery] = useState(''),
    [tab, setTab] = useState<'payments' | 'refunds'>('payments'),
    [method, setMethod] = useState('All'),
    [status, setStatus] = useState('All')
  const scoped = admin.state.payments.filter(
    (row) => admin.branchId === 'all' || row.branchId === admin.branchId,
  )
  const rows = scoped.filter(
    (row) =>
      `${row.id} ${row.orderId} ${row.reference} ${admin.state.customers.find((customer) => customer.id === row.customerId)?.name ?? ''}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (method === 'All' || row.method === method) &&
      (status === 'All' || row.status === status),
  )
  const refunds = admin.state.refunds.filter(
    (row) =>
      (admin.branchId === 'all' || row.branchId === admin.branchId) &&
      `${row.id} ${row.orderId} ${row.paymentId} ${row.reason}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  )
  const columns: Column<Payment>[] = [
    {
      key: 'id',
      label: 'Payment',
      render: (row) => (
        <Link className="admin-record-link" to={`/payments/${row.id}`}>
          <strong>{row.id}</strong>
          <small>
            {displayDate(row.createdAt)} · {row.purpose}
          </small>
        </Link>
      ),
    },
    {
      key: 'customer',
      label: 'Customer / reference',
      render: (row) => (
        <span className="admin-cell-stack">
          <strong>
            {
              admin.state.customers.find(
                (customer) => customer.id === row.customerId,
              )?.name
            }
          </strong>
          <small>{row.orderId || row.reference}</small>
        </span>
      ),
    },
    { key: 'method', label: 'Method', render: (row) => row.method },
    {
      key: 'amount',
      label: 'Attempted amount',
      sortValue: (row) => row.amount,
      render: (row) => money(row.amount),
    },
    {
      key: 'status',
      label: 'Result',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'action',
      label: 'Receipt',
      render: (row) => (
        <Link className="admin-text-button" to={`/payments/${row.id}`}>
          View record
        </Link>
      ),
    },
  ]
  const refundColumns: Column<Refund>[] = [
    {
      key: 'id',
      label: 'Refund',
      render: (row) => (
        <span className="admin-cell-stack">
          <strong>{row.id}</strong>
          <small>{displayDate(row.createdAt)}</small>
        </span>
      ),
    },
    {
      key: 'order',
      label: 'Order / payment',
      render: (row) => (
        <Link className="admin-record-link" to={`/payments/${row.paymentId}`}>
          <strong>{row.orderId}</strong>
          <small>{row.paymentId}</small>
        </Link>
      ),
    },
    {
      key: 'amount',
      label: 'Amount',
      sortValue: (row) => row.amount,
      render: (row) => money(row.amount),
    },
    {
      key: 'destination',
      label: 'Destination',
      render: (row) =>
        row.destination === 'Wallet' ? (
          <Link to={`/wallet/${row.customerId}`}>Customer wallet</Link>
        ) : (
          row.destination
        ),
    },
    { key: 'reason', label: 'Reason', render: (row) => row.reason },
  ]
  return (
    <>
      <PageHeading
        eyebrow="THOUGHTFUL RECORDS. CLEARER MONEY FLOW."
        title="Payments & refunds."
        description="A traceable history of demo payment attempts, receipts and refund decisions."
        actions={
          <Link className="ops-primary-button" to="/payments/collections">
            Pending collections
          </Link>
        }
      />
      <div className="admin-metrics four-metrics">
        <MetricCard
          label="Today’s net collections"
          value={money(netCollections(admin.state, admin.branchId, dayKey()))}
          note="Cash inflow less original-method refunds"
          icon="coins"
        />
        <MetricCard
          label="Successful order receipts"
          value={
            scoped.filter(
              (row) => row.status === 'Succeeded' && row.purpose === 'Order',
            ).length
          }
          note="Includes wallet-funded receipts"
          icon="checkCircle"
          tone="green"
        />
        <MetricCard
          label="Failed / cancelled attempts"
          value={scoped.filter((row) => row.status !== 'Succeeded').length}
          note="Balances remain unchanged"
          icon="info"
          tone="amber"
        />
        <MetricCard
          label="Refunds in scope"
          value={
            admin.state.refunds.filter(
              (row) =>
                admin.branchId === 'all' || row.branchId === admin.branchId,
            ).length
          }
          note="Every refund links to its payment"
          icon="refresh"
          tone="pink"
        />
      </div>
      <Panel
        title="Transaction register"
        description="Net collections exclude wallet redemptions; top-ups count as new cash inflow."
        action={
          <Button
            variant="secondary"
            onClick={() =>
              tab === 'payments'
                ? exportCsv(
                    'zippy-payments.csv',
                    [
                      'Payment',
                      'Order',
                      'Purpose',
                      'Method',
                      'Amount INR',
                      'Status',
                      'Date',
                    ],
                    rows.map((row) => [
                      row.id,
                      row.orderId,
                      row.purpose,
                      row.method,
                      row.amount,
                      row.status,
                      row.createdAt,
                    ]),
                  )
                : exportCsv(
                    'zippy-refunds.csv',
                    [
                      'Refund',
                      'Payment',
                      'Amount INR',
                      'Destination',
                      'Reason',
                      'Date',
                    ],
                    refunds.map((row) => [
                      row.id,
                      row.paymentId,
                      row.amount,
                      row.destination,
                      row.reason,
                      row.createdAt,
                    ]),
                  )
            }
          >
            Export matching records
          </Button>
        }
      >
        <div className="admin-toolbar">
          <div className="admin-segmented" aria-label="Transaction type">
            <button
              type="button"
              aria-pressed={tab === 'payments'}
              onClick={() => {
                setTab('payments')
                setQuery('')
              }}
            >
              Payments
            </button>
            <button
              type="button"
              aria-pressed={tab === 'refunds'}
              onClick={() => {
                setTab('refunds')
                setQuery('')
              }}
            >
              Refunds
            </button>
          </div>
          <SearchBox
            value={query}
            onChange={setQuery}
            label="Search transactions"
            placeholder="Transaction, order or reference…"
          />
          {tab === 'payments' && (
            <>
              <select
                aria-label="Filter payment method"
                value={method}
                onChange={(event) => setMethod(event.target.value)}
              >
                {['All', 'Cash', 'UPI', 'Card', 'Bank transfer', 'Wallet'].map(
                  (value) => (
                    <option key={value}>{value}</option>
                  ),
                )}
              </select>
              <select
                aria-label="Filter payment result"
                value={status}
                onChange={(event) => setStatus(event.target.value)}
              >
                {['All', 'Succeeded', 'Failed', 'Cancelled'].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </>
          )}
        </div>
        {tab === 'payments' ? (
          <DataTable rows={rows} columns={columns} label="Payment history" />
        ) : (
          <DataTable
            rows={refunds}
            columns={refundColumns}
            label="Refund history"
          />
        )}
      </Panel>
    </>
  )
}
