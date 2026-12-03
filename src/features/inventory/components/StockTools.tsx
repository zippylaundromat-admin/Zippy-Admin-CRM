import { useState, type FormEvent } from 'react'
import { useManagement } from '@/features/management/context/ManagementContext'
import type { RecordRow, Movement } from '@/features/management/types'
import { text, number } from '@/features/management/types'
import { Panel, Field } from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { dayKey, makeId } from '@/utils/date'
import { exportCsv } from '@/utils/exportCsv'
function StockDialog({ item, onClose }: { item: RecordRow; onClose: () => void }) {
  const management = useManagement(), [id] = useState(() => makeId('MV')), [kind, setKind] = useState('Receive'), [quantity, setQuantity] = useState(1), [reason, setReason] = useState(''), [error, setError] = useState('')
  function submit(event: FormEvent) { event.preventDefault(); const result = management.stock(id, item.id, kind, quantity, reason); if (result.error) { setError(result.error); return } onClose() }
  return <Dialog title="Record stock movement" onClose={onClose} className="admin-dialog"><form className="admin-dialog-body" onSubmit={submit}><p>{text(item, 'name')} · {number(item, 'stock')} {text(item, 'unit')} available</p><Field label="Movement"><select value={kind} onChange={(event) => setKind(event.target.value)}><option>Receive</option><option>Consume</option><option>Set counted stock</option></select></Field><Field label={kind === 'Set counted stock' ? 'Counted closing stock' : 'Quantity'}><input type="number" required min={kind === 'Set counted stock' ? 0 : text(item, 'unit') === 'piece' ? 1 : 0.01} max={1000000} step={text(item, 'unit') === 'piece' ? 1 : 0.01} value={quantity} onChange={(event) => setQuantity(Number(event.target.value))} /></Field><Field label="Reason / reference"><textarea required minLength={3} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} /></Field>{error && <p className="admin-form-error" role="alert">{error}</p>}<div className="admin-form-actions"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit">Record movement</Button></div></form></Dialog>
}
export function StockTools({ item }: { item: RecordRow }) {
  const management = useManagement(), [open, setOpen] = useState(false), rows = [...management.state.movements.filter((row) => row.itemId === item.id)].reverse()
  const columns: Column<Movement>[] = [{ key: 'date', label: 'Date / reference', render: (row) => <span className="admin-cell-stack"><strong>{dayKey(new Date(row.at))}</strong><small>{row.id}</small></span> }, { key: 'delta', label: 'Movement', render: (row) => <strong className={row.delta >= 0 ? 'ops-credit' : 'admin-amount-due'}>{row.delta >= 0 ? '+' : ''}{row.delta} {text(item, 'unit')}</strong> }, { key: 'balance', label: 'Closing stock', render: (row) => row.balance }, { key: 'reason', label: 'Reason', render: (row) => row.reason }]
  return <Panel title="Stock ledger" description="Opening stock and every subsequent movement remain traceable." action={<div className="admin-heading-actions"><Button variant="secondary" onClick={() => exportCsv('zippy-stock-ledger.csv', ['Entry', 'Date', 'Movement', 'Closing stock', 'Reason'], rows.map((row) => [row.id, row.at, row.delta, row.balance, row.reason]))}>Export ledger</Button><Button onClick={() => setOpen(true)}>Record movement</Button></div>}><DataTable rows={rows} columns={columns} label="Inventory stock ledger" />{open && <StockDialog item={item} onClose={() => setOpen(false)} />}</Panel>
}
