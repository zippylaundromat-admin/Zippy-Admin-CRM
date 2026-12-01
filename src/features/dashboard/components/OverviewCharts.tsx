import { useId, useState } from 'react'
import type { AdminOrder, CatalogueItem, Payment, Refund } from '@/types/admin'
import { Panel } from '@/components/admin/Primitives'
import { dayKey, displayDate, money, shiftDay } from '@/utils/date'
export function RevenueChart({
  orders,
  days,
  payments,
  refunds,
}: {
  orders: AdminOrder[]
  payments: Payment[]
  refunds: Refund[]
  days: number
}) {
  const id = useId(),
    [point, setPoint] = useState<number | null>(null)
  const billedByDay = new Map<string, number>()
  const paidByDay = new Map<string, number>()
  for (const order of orders) {
    if (order.status === 'Cancelled' || !order.invoiceIssued) continue
    const issuedAt =
      order.history.find((entry) => entry.title === 'Demo invoice issued')
        ?.at ?? order.createdAt
    const created = dayKey(new Date(issuedAt))
    billedByDay.set(created, (billedByDay.get(created) ?? 0) + order.total)
  }
  for (const payment of payments) {
    if (payment.status !== 'Succeeded' || payment.method === 'Wallet') continue
    const paid = dayKey(new Date(payment.createdAt))
    paidByDay.set(paid, (paidByDay.get(paid) ?? 0) + payment.amount)
  }
  for (const refund of refunds) {
    if (refund.destination !== 'Original method') continue
    const paid = dayKey(new Date(refund.createdAt))
    paidByDay.set(paid, (paidByDay.get(paid) ?? 0) - refund.amount)
  }
  const values = Array.from({ length: days }, (_, index) => {
    const day = shiftDay(dayKey(), index - days + 1)
    return {
      day,
      billed: billedByDay.get(day) ?? 0,
      paid: paidByDay.get(day) ?? 0,
    }
  })
  const max =
    Math.max(1000, ...values.flatMap((row) => [row.billed, row.paid])) * 1.12
  const min = Math.min(0, ...values.map((row) => row.paid)) * 1.12
  const x = (index: number) => 54 + index * (540 / (values.length - 1)),
    y = (value: number) => 176 - ((value - min) / (max - min)) * 144
  const line = (key: 'billed' | 'paid') =>
    values
      .map(
        (row, index) => `${index === 0 ? 'M' : 'L'}${x(index)},${y(row[key])}`,
      )
      .join(' ')
  const selected = values[Math.min(point ?? days - 1, values.length - 1)]!
  return (
    <Panel
      title="Collections & billing"
      description="A clearer picture of your daily business."
      action={
        <div className="chart-legend">
          <span>
            <i className="legend-blue" />
            Billed
          </span>
          <span>
            <i className="legend-pink" />
            Net collected
          </span>
        </div>
      }
    >
      <div className="chart-summary">
        <div>
          <strong>
            {money(values.reduce((sum, row) => sum + row.paid, 0))}
          </strong>
          <span>net collected in {days} days</span>
        </div>
        <small>
          {displayDate(selected.day, true)} · Billed {money(selected.billed)} ·
          Collected {money(selected.paid)}
        </small>
      </div>
      <figure className="admin-revenue-chart">
        <svg viewBox="0 0 640 220" role="img" aria-labelledby={`${id}-title`}>
          <title id={`${id}-title`}>
            Daily billed and collected amounts for the last {days} days.
            Detailed values follow below.
          </title>
          <defs>
            <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="#008ACB" stopOpacity="0.16" />
              <stop offset="1" stopColor="#008ACB" stopOpacity="0" />
            </linearGradient>
          </defs>
          {[0, 1, 2, 3].map((value) => (
            <g key={value}>
              <line
                x1="54"
                x2="608"
                y1={32 + value * 48}
                y2={32 + value * 48}
                stroke="#e4edf4"
                strokeDasharray="4 5"
              />
              <text x="0" y={36 + value * 48} fill="#607688" fontSize="10">
                ₹
                {new Intl.NumberFormat('en-IN', {
                  notation: 'compact',
                  maximumFractionDigits: 1,
                }).format(max - ((max - min) * value) / 3)}
              </text>
            </g>
          ))}
          <path
            d={`${line('billed')} L${x(values.length - 1)},${y(0)} L54,${y(0)} Z`}
            fill={`url(#${id}-fill)`}
          />
          <path
            d={line('billed')}
            fill="none"
            stroke="#008ACB"
            strokeWidth="2.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d={line('paid')}
            fill="none"
            stroke="#E83E83"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {values.map((row, index) => (
            <g key={row.day}>
              {(index === 0 ||
                index === values.length - 1 ||
                index % Math.ceil(days / 6) === 0) && (
                <text
                  x={x(index)}
                  y="205"
                  textAnchor="middle"
                  fill="#607688"
                  fontSize="10"
                >
                  {displayDate(row.day, true)}
                </text>
              )}
              <circle
                cx={x(index)}
                cy={y(row.paid)}
                r={selected.day === row.day ? 5 : 3}
                fill="#E83E83"
                stroke="#fff"
                strokeWidth="2"
                tabIndex={0}
                role="img"
                aria-label={`${displayDate(row.day)}: billed ${money(row.billed)}, collected ${money(row.paid)}`}
                onFocus={() => setPoint(index)}
                onMouseEnter={() => setPoint(index)}
                onClick={() => setPoint(index)}
              />
            </g>
          ))}
        </svg>
        <figcaption className="sr-only">
          Amounts come from the currently selected branch scope. Focus a point
          to inspect its values.
        </figcaption>
      </figure>
      <details className="chart-data">
        <summary>View chart data</summary>
        <div
          className="admin-table-scroll"
          tabIndex={0}
          role="region"
          aria-label="Billing chart data"
        >
          <table className="admin-table">
            <caption className="sr-only">Daily chart values</caption>
            <thead>
              <tr>
                <th>Date</th>
                <th>Billed</th>
                <th>Collected</th>
              </tr>
            </thead>
            <tbody>
              {values.map((row) => (
                <tr key={row.day}>
                  <td>{displayDate(row.day, true)}</td>
                  <td>{money(row.billed)}</td>
                  <td>{money(row.paid)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </Panel>
  )
}
export function ServiceMix({
  orders,
  catalogue,
  days,
}: {
  orders: AdminOrder[]
  catalogue: CatalogueItem[]
  days: number
}) {
  const start = shiftDay(dayKey(), 1 - days)
  const valid = orders.filter(
    (row) =>
      row.status !== 'Cancelled' && dayKey(new Date(row.createdAt)) >= start,
  )
  const colors = ['#008ACB', '#E83E83', '#22a89a', '#526da2']
  const categories = ['Laundry', 'Dry cleaning', 'Ironing', 'Premium care']
  const values = categories.map((label) => ({
    label,
    value: valid.filter(
      (row) =>
        catalogue.find((item) => item.id === row.itemId)?.category === label,
    ).length,
  }))
  const circumference = 2 * Math.PI * 58
  let offset = 0
  return (
    <Panel
      title="Care, by category"
      description={`Order mix · last ${days} days`}
    >
      <div className="admin-donut">
        <svg
          viewBox="0 0 160 160"
          role="img"
          aria-label={`${valid.length} orders. ${values.map((row) => `${row.label}: ${row.value}`).join('. ')}`}
        >
          <circle
            cx="80"
            cy="80"
            r="58"
            fill="none"
            stroke="#edf3f8"
            strokeWidth="19"
          />
          {values.map((row, index) => {
            const length = valid.length
              ? (row.value / valid.length) * circumference
              : 0
            const startOffset = offset
            offset += length
            return (
              <circle
                key={row.label}
                cx="80"
                cy="80"
                r="58"
                fill="none"
                stroke={colors[index]}
                strokeWidth="19"
                strokeDasharray={`${Math.max(0, length - (length ? 3 : 0))} ${circumference - Math.max(0, length - (length ? 3 : 0))}`}
                strokeDashoffset={-startOffset}
                transform="rotate(-90 80 80)"
              />
            )
          })}
          <text
            x="80"
            y="79"
            textAnchor="middle"
            fill="#183e52"
            fontSize="26"
            fontWeight="800"
          >
            {valid.length}
          </text>
          <text x="80" y="99" textAnchor="middle" fill="#607688" fontSize="10">
            total orders
          </text>
        </svg>
      </div>
      <div className="donut-legend">
        {values.map((row, index) => (
          <div key={row.label}>
            <span>
              <i style={{ background: colors[index] }} />
              {row.label}
            </span>
            <strong>
              {row.value}
              <small>
                {valid.length
                  ? Math.round((row.value / valid.length) * 100)
                  : 0}
                %
              </small>
            </strong>
          </div>
        ))}
      </div>
    </Panel>
  )
}
