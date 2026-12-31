import { useState, type FormEvent } from 'react'
import { Dialog as AdminDialog } from '@/components/admin/AdminDialog'
import { Dialog as CrmDialog } from '@/features/crm/components/CrmDialog'
import { Button } from '@/components/ui/Button'
import { recordInventoryMovement, saveInventoryItem, type InventoryItem } from '../data/inventoryRepository'
import '../inventory-live.css'

type Branch = { id: string; name: string }
type Base = { admin: boolean; onClose: () => void; onSaved: () => Promise<void | boolean> }

function Actions({ admin, busy, onClose, label }: { admin: boolean; busy: boolean; onClose: () => void; label: string }) {
  return <div className={admin ? 'admin-form-actions' : 'crm-dialog-actions'}>
    {admin ? <><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? 'Saving…' : label}</Button></>
      : <><button type="button" className="crm-button crm-button-light" onClick={onClose}>Cancel</button><button type="submit" className="crm-button" disabled={busy}>{busy ? 'Saving…' : label}</button></>}
  </div>
}

export function InventoryItemDialog({ admin, item, branches, initialBranch, onClose, onSaved }: Base & { item: InventoryItem | null; branches: Branch[]; initialBranch: string }) {
  const Frame = admin ? AdminDialog : CrmDialog
  const [branchId, setBranchId] = useState(item?.branchId ?? initialBranch)
  const [name, setName] = useState(item?.name ?? '')
  const [code, setCode] = useState(item?.code ?? '')
  const [unit, setUnit] = useState<InventoryItem['unit']>(item?.unit ?? 'piece')
  const [opening, setOpening] = useState(0)
  const [reorder, setReorder] = useState(item?.reorder ?? 0)
  const [cost, setCost] = useState(item ? item.costPaise / 100 : 0)
  const [supplier, setSupplier] = useState(item?.supplier ?? '')
  const [status, setStatus] = useState<InventoryItem['status']>(item?.status ?? 'active')
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [requestId] = useState(() => crypto.randomUUID())
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!branches.some(branch => branch.id === branchId)) { setError('Choose an authorized branch.'); return }
    if (!Number.isFinite(cost) || !Number.isFinite(opening) || !Number.isFinite(reorder) || cost < 0 || opening < 0 || reorder < 0 || (unit === 'piece' && (!Number.isInteger(opening) || !Number.isInteger(reorder)))) { setError('Enter valid non-negative quantities and cost. Piece quantities must be whole numbers.'); return }
    setBusy(true); setError('')
    try {
      await saveInventoryItem({ ...(item ? { id: item.id, updatedAt: item.updatedAt } : {}), branchId, name, code, unit, opening, reorder, costPaise: Math.round(cost * 100), supplier, status }, requestId)
      await onSaved(); onClose()
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to save stock item.') }
    finally { setBusy(false) }
  }
  return <Frame title={item ? 'Edit stock item' : 'Add stock item'} onClose={onClose} className={admin ? 'admin-dialog admin-dialog-wide' : 'crm-dialog'}>
    <form className={`${admin ? 'admin-dialog-body' : 'crm-form'} inventory-form`} onSubmit={submit}>
      <p>Stock changes are recorded in the movement ledger. Branch and unit are fixed after creation.</p>
      <div className="inventory-fields">
        <label>Item name<input required minLength={2} maxLength={150} value={name} onChange={event => setName(event.target.value)} /></label>
        <label>Item code<input required minLength={3} maxLength={24} pattern="[A-Za-z0-9-]+" value={code} onChange={event => setCode(event.target.value.toUpperCase())} /></label>
        <label>Branch<select required value={branchId} disabled={!!item} onChange={event => setBranchId(event.target.value)}>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>
        <label>Unit<select value={unit} disabled={!!item} onChange={event => setUnit(event.target.value as InventoryItem['unit'])}><option value="piece">piece</option><option value="kg">kg</option><option value="litre">litre</option></select></label>
        {!item && <label>Opening stock<input type="number" required min="0" max="1000000" step={unit === 'piece' ? '1' : '0.001'} value={opening} onChange={event => setOpening(Number(event.target.value))} /></label>}
        {item && <label>Current stock<input value={`${item.stock} ${item.unit}`} disabled readOnly /></label>}
        <label>Low stock threshold<input type="number" required min="0" max="1000000" step={unit === 'piece' ? '1' : '0.001'} value={reorder} onChange={event => setReorder(Number(event.target.value))} /></label>
        <label>Unit cost (₹)<input type="number" required min="0" max="1000000" step="0.01" value={cost} onChange={event => setCost(Number(event.target.value))} /></label>
        <label>Supplier<input required minLength={2} maxLength={150} value={supplier} onChange={event => setSupplier(event.target.value)} /></label>
        <label>Status<select value={status} onChange={event => setStatus(event.target.value as InventoryItem['status'])}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
      </div>
      {error && <p className={admin ? 'admin-form-error' : 'crm-error'} role="alert">{error}</p>}
      <Actions admin={admin} busy={busy} onClose={onClose} label={item ? 'Save item' : 'Add item'} />
    </form>
  </Frame>
}

export function InventoryMovementDialog({ admin, item, onClose, onSaved }: Base & { item: InventoryItem }) {
  const Frame = admin ? AdminDialog : CrmDialog
  const [kind, setKind] = useState<'receipt' | 'consumption' | 'count'>('receipt')
  const [quantity, setQuantity] = useState(1), [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [requestId] = useState(() => crypto.randomUUID())
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!Number.isFinite(quantity) || quantity < (kind === 'count' ? 0 : item.unit === 'piece' ? 1 : 0.001) || (item.unit === 'piece' && !Number.isInteger(quantity))) { setError('Enter a valid stock quantity.'); return }
    if (kind === 'consumption' && quantity > item.stock) { setError('Stock cannot become negative. Refresh and check the current balance.'); return }
    setBusy(true); setError('')
    try { await recordInventoryMovement(item, kind, quantity, reason, requestId); await onSaved(); onClose() }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to record stock movement.') }
    finally { setBusy(false) }
  }
  return <Frame title="Record stock movement" onClose={onClose} className={admin ? 'admin-dialog' : 'crm-dialog'}>
    <form className={`${admin ? 'admin-dialog-body' : 'crm-form'} inventory-form`} onSubmit={submit}>
      <p><strong>{item.name}</strong> · {item.stock} {item.unit} available. Stock cannot become negative.</p>
      <div className="inventory-fields">
        <label>Movement<select value={kind} onChange={event => setKind(event.target.value as typeof kind)}><option value="receipt">Stock In</option><option value="consumption">Stock Out</option><option value="count">Set counted stock</option></select></label>
        <label>{kind === 'count' ? 'Counted closing stock' : `Quantity (${item.unit})`}<input type="number" required min={kind === 'count' ? 0 : item.unit === 'piece' ? 1 : 0.001} max="1000000" step={item.unit === 'piece' ? '1' : '0.001'} value={quantity} onChange={event => setQuantity(Number(event.target.value))} /></label>
        <label className="inventory-wide">Reason / reference<textarea required minLength={3} maxLength={300} value={reason} onChange={event => setReason(event.target.value)} /></label>
      </div>
      {error && <p className={admin ? 'admin-form-error' : 'crm-error'} role="alert">{error}</p>}
      <Actions admin={admin} busy={busy} onClose={onClose} label="Record movement" />
    </form>
  </Frame>
}
