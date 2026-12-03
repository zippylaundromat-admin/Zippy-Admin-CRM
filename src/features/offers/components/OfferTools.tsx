import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useManagement } from '@/features/management/context/ManagementContext'
import { offerDiscount } from '@/features/management/rules'
import type { RecordRow, Redemption } from '@/features/management/types'
import { Panel, Field, DetailList } from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { makeId, money, displayDate } from '@/utils/date'
import { readOperations, saveOperations, useOperationsRevision } from '@/features/admin/operations/store'

function OfferDialog({ row, onClose }: { row: RecordRow; onClose: () => void }) {
  const admin = useAdmin(), management = useManagement(), [id] = useState(() => makeId('USE'))
  const [orderId, setOrderId] = useState(''), [error, setError] = useState('')
  const orders = admin.state.orders.filter(order => order.status !== 'Cancelled' && (admin.branchId === 'all' || order.branchId === admin.branchId) && (row['branchId'] === 'all' || order.branchId === row['branchId']))
  const order = orders.find(order => order.id === orderId)
  const rule = readOperations(`offer:${row.id}`)
  const quote = order ? offerDiscount(row, order.subtotal, order.branchId) : { error: 'Choose an order to check eligibility.', discount: 0 }
  function eligibility() {
    if (!order) return 'Choose an order.'
    if (quote.error) return quote.error
    const uses = management.state.redemptions.filter(item => item.offerId === row.id).map(item => readOperations(`redemption:${item.id}`)).filter(Boolean)
    if (uses.some(use => use?.['orderId'] === order.id)) return 'This offer already has a recorded use for this order.'
    if (rule?.['services'] && order.lines.some(line => !(rule['services'] as string[]).includes(line.itemId))) return 'One or more services on this order are excluded.'
    const prior = admin.state.orders.some(item => item.customerId === order.customerId && item.id !== order.id && item.status !== 'Cancelled' && (item.createdAt < order.createdAt || (item.createdAt === order.createdAt && item.id < order.id)))
    if (rule?.['firstOrderOnly'] && prior) return 'This customer already has an earlier order.'
    if (uses.filter(use => use?.['customerId'] === order.customerId).length >= Number(rule?.['customerLimit'] ?? 1)) return 'This customer has reached the redemption limit.'
    return null
  }
  const problem = eligibility()
  function submit(event: FormEvent) {
    event.preventDefault()
    if (problem || !order) { setError(problem ?? 'Choose an order.'); return }
    const result = management.useOffer(id, row.id, order.branchId, order.subtotal)
    if (result.error) { setError(result.error); return }
    saveOperations(`redemption:${id}`, { customerId: order.customerId, orderId: order.id }); onClose()
  }
  return <Dialog title="Check offer eligibility" onClose={onClose} className="admin-dialog"><form className="admin-dialog-body" onSubmit={submit}>
    <Field label="Customer order"><select required value={orderId} onChange={event => { setOrderId(event.target.value); setError('') }}><option value="">Select an order</option>{orders.map(order => <option key={order.id} value={order.id}>{order.id} · {order.snapshot.customer}</option>)}</select></Field>
    {order && <DetailList items={[[ 'Branch', order.snapshot.branch ], ['Service subtotal', money(order.subtotal)], ['Eligible discount', problem ? 'Not eligible' : money(quote.discount)]]} />}
    <p className="admin-callout">{problem ?? 'Eligible. Recording use updates the static usage register; saved invoices and balances stay unchanged.'}</p>
    {error && <p className="admin-form-error" role="alert">{error}</p>}<div className="admin-form-actions"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!!problem}>Record simulated use</Button></div>
  </form></Dialog>
}
export function OfferTools({ row }: { row: RecordRow }) {
  useOperationsRevision()
  const management = useManagement(), [open, setOpen] = useState(false), rows = management.state.redemptions.filter(item => item.offerId === row.id)
  const columns: Column<Redemption>[] = [
    { key: 'id', label: 'Use / order', render: item => { const link = readOperations(`redemption:${item.id}`); return <span className="admin-cell-stack"><strong>{item.id}</strong>{link ? <Link to={`/orders/${String(link['orderId'])}`}>{String(link['orderId'])}</Link> : <small>Legacy simulation · no order linked</small>}</span> } },
    { key: 'customer', label: 'Customer', render: item => { const link = readOperations(`redemption:${item.id}`); return link ? <Link to={`/customers/${String(link['customerId'])}`}>{String(link['customerId'])}</Link> : 'Not recorded' } },
    { key: 'date', label: 'Date', render: item => displayDate(item.at) }, { key: 'subtotal', label: 'Subtotal', render: item => money(item.subtotal) }, { key: 'discount', label: 'Discount', render: item => money(item.discount) },
  ]
  return <Panel title="Eligibility & usage" action={<Button onClick={() => setOpen(true)}>Check eligibility</Button>}><DataTable rows={rows} columns={columns} label="Offer usage register" />{open && <OfferDialog row={row} onClose={() => setOpen(false)} />}</Panel>
}
