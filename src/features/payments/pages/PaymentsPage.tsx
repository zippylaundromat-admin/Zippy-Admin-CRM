import { AdminSkeleton } from '@/components/admin/Primitives'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Refund } from '@/types/admin'
import { useCrmFinance, type CrmFinancePayment } from '@/features/crm/payments/data/useCrmFinance'
import { registerAdminRefresh } from '@/features/admin/context/adminRefreshRegistry'
import { readableReference } from '@/features/crm/utils/references'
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
import { dayKey, displayDate, money } from '@/utils/date'
import { exportCsv } from '@/utils/exportCsv'
export function PaymentsPage() {
  const admin = useAdmin(), finance = useCrmFinance(),
    [query, setQuery] = useState(''),
    [tab, setTab] = useState<'payments' | 'refunds'>('payments'),
    [method, setMethod] = useState('All'),
    [status, setStatus] = useState('All'), [from, setFrom] = useState(''), [to, setTo] = useState('')
  useEffect(() => registerAdminRefresh(finance.refresh), [finance.refresh])
  const scoped = finance.payments.filter(
    (row) => admin.branchId === 'all' || row.branchId === admin.branchId,
  )
  const rows = scoped.filter(
    (row) =>
      `${row.id} ${row.orderId} ${row.reference} ${admin.state.customers.find((customer) => customer.id === row.customerId)?.name ?? ''}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (method === 'All' || row.method === method) &&
      (status === 'All' || row.status === status) &&
      (!from || dayKey(new Date(row.createdAt)) >= from) && (!to || dayKey(new Date(row.createdAt)) <= to),
  )
  const refunds = finance.refunds.filter(
    (row) =>
      (admin.branchId === 'all' || row.branchId === admin.branchId) &&
      `${row.id} ${row.orderId} ${row.paymentId} ${row.reason}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (!from || dayKey(new Date(row.createdAt)) >= from) && (!to || dayKey(new Date(row.createdAt)) <= to),
  )
  const columns: Column<CrmFinancePayment>[] = [
    {
      key: 'id',
      label: 'Payment',
      render: (row) => (
        <Link className="admin-record-link" to={`/payments/${row.id}`}>
          <strong>{readableReference(row.id, 'PAY')}</strong>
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
          <small>{admin.state.orders.find(order => order.backendId === row.orderId)?.id || readableReference(row.reference, 'REF')}</small>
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
          <strong>{readableReference(row.id, 'RF')}</strong>
          <small>{displayDate(row.createdAt)}</small>
        </span>
      ),
    },
    {
      key: 'order',
      label: 'Order / payment',
      render: (row) => (
        <Link className="admin-record-link" to={`/payments/${row.paymentId}`}>
          <strong>{admin.state.orders.find(order => order.backendId === row.orderId)?.id || 'Order'}</strong>
          <small>{readableReference(row.paymentId, 'PAY')}</small>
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
        title="Payments"
        description="A traceable history of payment attempts, receipts and refund decisions."
        actions={
          <Link className="ops-primary-button" to="/payments/collections">
            Pending collections
          </Link>
        }
      />
      <div className="admin-metrics four-metrics">
        <MetricCard
          label="Today’s net collections"
          value={finance.loading ? 'Loading…' : money(scoped.filter(row => row.status === 'Succeeded' && row.method !== 'Wallet' && dayKey(new Date(row.createdAt)) === dayKey()).reduce((sum, row) => sum + row.amount, 0) - finance.refunds.filter(row => (admin.branchId === 'all' || row.branchId === admin.branchId) && row.destination === 'Original method' && dayKey(new Date(row.createdAt)) === dayKey()).reduce((sum, row) => sum + row.amount, 0))}
          note="Cash inflow less original-method refunds"
          icon="coins"
        />
        <MetricCard
          label="Successful order receipts"
          value={finance.loading ? 'Loading…' :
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
          value={finance.loading ? 'Loading…' : scoped.filter((row) => row.status !== 'Succeeded').length}
          note="Balances remain unchanged"
          icon="info"
          tone="amber"
        />
        <MetricCard
          label="Refunds in scope"
          value={finance.loading ? 'Loading…' :
            finance.refunds.filter(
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
        {finance.error && <p role="alert" className="admin-form-error">{finance.error}</p>}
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
          <input type="date" aria-label="From date (IST)" value={from} onChange={event => setFrom(event.target.value)} />
          <input type="date" aria-label="Through date (IST)" value={to} min={from || undefined} onChange={event => setTo(event.target.value)} />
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
                {['All', 'Pending', 'Succeeded', 'Failed', 'Cancelled'].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </>
          )}
        </div>
        {finance.loading ? <AdminSkeleton variant="table" /> : tab === 'payments' ? (
          <DataTable key={`${admin.branchId}-${query}-${method}-${status}-${from}-${to}`} rows={rows} columns={columns} label="Payment history" />
        ) : (
          <DataTable
            key={`${admin.branchId}-${query}-${from}-${to}-refunds`}
            rows={refunds}
            columns={refundColumns}
            label="Refund history"
          />
        )}
      </Panel>
    </>
  )
}
