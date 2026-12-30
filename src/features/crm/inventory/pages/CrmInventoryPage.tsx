import { useState } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { money, displayDate } from '@/utils/date'
import { InventoryItemDialog, InventoryMovementDialog } from '@/features/inventory/components/InventoryDialogs'
import { useInventory } from '@/features/inventory/data/useInventory'
import type { InventoryItem } from '@/features/inventory/data/inventoryRepository'
import { useCrm } from '../../context/CrmContext'
import { useCrmAccess } from '../../access/CrmAccessContext'
import { CrmBadge, CrmPanel, CrmTable, CrmSkeletonBar } from '../../components/CrmPrimitives'
import { Dialog } from '../../components/CrmDialog'
import { inPeriod } from '../../utils/filters'

export function CrmInventoryPage() {
  const admin = useAdmin(), crm = useCrm(), access = useCrmAccess(), inventory = useInventory()
  const [view, setView] = useState<'stock' | 'ledger'>('stock'), [level, setLevel] = useState<'all' | 'low'>('all')
  const [ledgerItem, setLedgerItem] = useState<string | null>(null), [selected, setSelected] = useState<InventoryItem | null>(null)
  const [edit, setEdit] = useState<InventoryItem | null | undefined>(undefined), [move, setMove] = useState<InventoryItem | null>(null)
  const branchName = (id: string) => admin.state.branches.find(branch => branch.id === id)?.name ?? 'Branch'
  const scoped = inventory.items.filter(item => access.canBranch(item.branchId) && access.can('inventory', 'view', item.branchId) && (admin.branchId === 'all' || admin.branchId === item.branchId))
  const canManage = (item: InventoryItem) => access.canBranch(item.branchId) && access.can('inventory', 'manage', item.branchId)
  const branches = admin.state.branches.filter(branch => (admin.branchId === 'all' || branch.id === admin.branchId) && access.canBranch(branch.id) && access.can('inventory', 'manage', branch.id))
  const low = scoped.filter(item => item.status === 'active' && item.stock <= item.reorder)
  const matches = (item: InventoryItem) => `${item.name} ${item.code} ${item.supplier} ${branchName(item.branchId)}`.toLowerCase().includes(crm.search.trim().toLowerCase())
  const rows = scoped.filter(item => matches(item) && (level === 'all' || low.some(lowItem => lowItem.id === item.id)))
  const itemById = new Map(scoped.map(item => [item.id, item]))
  const ledger = inventory.movements.filter(entry => { const item = itemById.get(entry.itemId); return item && matches(item) && (!ledgerItem || entry.itemId === ledgerItem) && inPeriod(entry.at, crm.from, crm.date) })
  const currentSelected = selected && scoped.find(item => item.id === selected.id)
  return <>
    <div className="crm-queue-tools inventory-toolbar"><div className="crm-tabs" role="group" aria-label="Inventory workspace"><button type="button" aria-pressed={view === 'stock'} onClick={() => setView('stock')}>Stock</button><button type="button" aria-pressed={view === 'ledger'} onClick={() => setView('ledger')}>Movement ledger</button></div><button type="button" className="crm-button crm-button-light" onClick={() => void inventory.refresh()}>Refresh</button></div>
    {inventory.error && <p className="crm-error" role="alert">{inventory.error} <button type="button" onClick={() => void inventory.refresh()}>Retry</button></p>}
    <div className="inventory-summary"><div><small>Stock items</small><strong>{inventory.loading ? <CrmSkeletonBar /> : scoped.length}</strong></div><div><small>Low stock</small><strong>{inventory.loading ? <CrmSkeletonBar /> : low.length}</strong></div><div><small>Estimated stock value</small><strong>{inventory.loading ? <CrmSkeletonBar /> : money(scoped.reduce((sum, item) => sum + item.stock * item.costPaise / 100, 0))}</strong></div></div>
    {view === 'stock' ? <CrmPanel title="Branch stock" subtitle="Live stock and reorder levels across your assigned branches." action={branches.length ? <button type="button" className="crm-button" onClick={() => setEdit(null)}>+ Add Item</button> : undefined}>
      <div className="crm-queue-tools inventory-toolbar"><div className="crm-tabs" role="group" aria-label="Inventory level"><button type="button" aria-pressed={level === 'all'} onClick={() => setLevel('all')}>All stock</button><button type="button" aria-pressed={level === 'low'} onClick={() => setLevel('low')}>Low stock</button></div></div>
      <CrmTable rows={rows} loading={inventory.loading && !inventory.error} label="CRM branch stock" onView={setSelected} columns={[
        { key: 'name', label: 'Stock item', render: item => <span className="crm-cell-stack"><strong>{item.name}</strong><small>{item.code}</small></span> },
        { key: 'branch', label: 'Branch', render: item => branchName(item.branchId) },
        { key: 'stock', label: 'Balance', render: item => `${item.stock} ${item.unit}` },
        { key: 'level', label: 'Level', render: item => <CrmBadge status={item.status === 'inactive' ? 'Inactive' : item.stock <= item.reorder ? 'Low stock' : 'Available'} /> },
      ]} />
    </CrmPanel> : <CrmPanel title="Movement ledger" subtitle="Recorded stock changes for the selected dates and branch." action={<select aria-label="Ledger item" value={ledgerItem ?? ''} onChange={event => setLedgerItem(event.target.value || null)}><option value="">All items</option>{scoped.map(item => <option key={item.id} value={item.id}>{item.name} · {branchName(item.branchId)}</option>)}</select>}>
      <CrmTable rows={ledger} loading={inventory.loading && !inventory.error} label="CRM stock movement ledger" columns={[
        { key: 'item', label: 'Stock item', render: entry => itemById.get(entry.itemId)?.name ?? 'Item' },
        { key: 'date', label: 'Recorded', render: entry => displayDate(entry.at) },
        { key: 'change', label: 'Change', render: entry => `${entry.type === 'receipt' ? 'Stock In' : entry.type === 'consumption' ? 'Stock Out' : entry.type === 'opening' ? 'Opening' : 'Count'} · ${entry.delta > 0 ? '+' : ''}${entry.delta}` },
        { key: 'balance', label: 'Closing stock', render: entry => `${entry.balance} ${itemById.get(entry.itemId)?.unit ?? ''}` },
        { key: 'reason', label: 'Reason', render: entry => entry.reason },
        { key: 'actor', label: 'Recorded by', render: entry => <span title={entry.recordedBy}>{entry.recordedBy.slice(0, 8)}</span> },
      ]} />
    </CrmPanel>}
    {currentSelected && <Dialog title={currentSelected.name} onClose={() => setSelected(null)} className="crm-dialog"><div className="crm-record-detail inventory-detail"><dl><div><dt>Code</dt><dd>{currentSelected.code}</dd></div><div><dt>Branch</dt><dd>{branchName(currentSelected.branchId)}</dd></div><div><dt>Current stock</dt><dd>{currentSelected.stock} {currentSelected.unit}</dd></div><div><dt>Low stock threshold</dt><dd>{currentSelected.reorder} {currentSelected.unit}</dd></div><div><dt>Unit cost</dt><dd>{money(currentSelected.costPaise / 100)}</dd></div><div><dt>Supplier</dt><dd>{currentSelected.supplier}</dd></div><div><dt>Status</dt><dd>{currentSelected.status}</dd></div></dl><div className="inventory-actions"><button type="button" className="crm-button crm-button-light" onClick={() => { setLedgerItem(currentSelected.id); setView('ledger'); setSelected(null) }}>View ledger</button>{canManage(currentSelected) && <><button type="button" className="crm-button crm-button-light" disabled={currentSelected.status === 'inactive'} onClick={() => { setMove(currentSelected); setSelected(null) }}>Stock In/Out</button><button type="button" className="crm-button" onClick={() => { setEdit(currentSelected); setSelected(null) }}>Edit Item</button></>}</div></div></Dialog>}
    {edit !== undefined && <InventoryItemDialog admin={false} item={edit} branches={branches} initialBranch={admin.branchId === 'all' ? branches[0]?.id ?? '' : admin.branchId} onClose={() => setEdit(undefined)} onSaved={inventory.refresh} />}
    {move && <InventoryMovementDialog admin={false} item={move} onClose={() => setMove(null)} onSaved={inventory.refresh} />}
  </>
}
