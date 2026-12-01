import { money } from '@/utils/date'
export function MiniChart({ rows, currency = false }: { rows: { label: string; value: number }[]; currency?: boolean }) {
  const max = Math.max(1, ...rows.map((row) => Math.abs(row.value)))
  return <figure className="m3-chart" aria-label="Values shown as labelled horizontal bars">{rows.map((row, index) => <div key={`${row.label}-${index}`}><span>{row.label}</span><div><i style={{ width: `${Math.abs(row.value) / max * 100}%`, background: index % 2 ? '#E83E83' : '#008ACB' }} /></div><strong>{currency ? money(row.value) : row.value.toLocaleString('en-IN')}</strong></div>)}{!rows.length && <p>No data in this view.</p>}<figcaption>Values reflect the selected demo records.</figcaption></figure>
}
