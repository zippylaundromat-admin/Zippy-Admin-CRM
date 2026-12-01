import { useState, type FormEvent } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useManagement } from '@/features/management/context/ManagementContext'
import { offerDiscount } from '@/features/management/rules'
import type { RecordRow, Redemption } from '@/features/management/types'
import { Panel, Field } from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { makeId, money, displayDate } from '@/utils/date'
function OfferDialog({ row, onClose }: { row: RecordRow; onClose: () => void }) {
  const admin = useAdmin(), management = useManagement(), [id] = useState(() => makeId('USE')), [branchId, setBranchId] = useState(admin.branchId === 'all' ? admin.state.branches[0]!.id : admin.branchId), [subtotal, setSubtotal] = useState(500), [error, setError] = useState(''), quote = offerDiscount(row, subtotal, branchId)
  function submit(event: FormEvent) { event.preventDefault(); const result = management.useOffer(id, row.id, branchId, subtotal); if (result.error) { setError(result.error); return } onClose() }
  return <Dialog title="Preview an offer in use" onClose={onClose} className="admin-dialog"><form className="admin-dialog-body" onSubmit={submit}><Field label="Branch"><select value={branchId} onChange={(event) => setBranchId(event.target.value)}>{admin.state.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></Field><Field label="Service subtotal (INR)"><input required type="number" min="0.01" max={1000000} step="0.01" value={subtotal} onChange={(event) => setSubtotal(Number(event.target.value))} /></Field><p className="admin-callout">{quote.error || `Eligible discount: ${money(quote.discount)}. Remaining subtotal: ${money(subtotal - quote.discount)}.`} Recording this simulation increments usage; it does not reprice an order, invoice or customer balance.</p>{error && <p className="admin-form-error" role="alert">{error}</p>}<div className="admin-form-actions"><Button variant="secondary" onClick={onClose}>Close preview</Button><Button type="submit" disabled={!!quote.error}>Record simulated use</Button></div></form></Dialog>
}
export function OfferTools({ row }: { row: RecordRow }) {
  const management = useManagement(), [open, setOpen] = useState(false), rows = management.state.redemptions.filter((item) => item.offerId === row.id)
  const columns: Column<Redemption>[] = [{ key: 'id', label: 'Simulation', render: (item) => item.id }, { key: 'date', label: 'Date', render: (item) => displayDate(item.at) }, { key: 'subtotal', label: 'Subtotal', render: (item) => money(item.subtotal) }, { key: 'discount', label: 'Discount', render: (item) => money(item.discount) }]
  return <Panel title="Eligibility & simulated usage" description="Date, branch, minimum subtotal, cap and usage limit are checked together." action={<Button onClick={() => setOpen(true)}>Preview offer</Button>}><DataTable rows={rows} columns={columns} label="Offer usage simulations" />{open && <OfferDialog row={row} onClose={() => setOpen(false)} />}</Panel>
}
