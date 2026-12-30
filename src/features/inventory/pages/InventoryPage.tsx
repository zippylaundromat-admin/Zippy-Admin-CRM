import { AdminSkeleton } from '@/components/admin/Primitives'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { PageHeading, Panel, MetricCard, SearchBox, StatusBadge } from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { Button } from '@/components/ui/Button'
import { money, displayDate } from '@/utils/date'
import { InventoryItemDialog, InventoryMovementDialog } from '../components/InventoryDialogs'
import { useInventory } from '../data/useInventory'
import type { InventoryItem, InventoryMovement } from '../data/inventoryRepository'

export function InventoryPage() {
  const admin = useAdmin(), inventory = useInventory()
  const [query, setQuery] = useState(''), [level, setLevel] = useState<'all' | 'low'>('all')
  const [view, setView] = useState<'stock' | 'ledger'>('stock'), [ledgerItem, setLedgerItem] = useState<string | null>(null)
  const [editing, setEditing] = useState<InventoryItem | null | undefined>(undefined), [moving, setMoving] = useState<InventoryItem | null>(null)
  const branchName = (id: string) => admin.state.branches.find(branch => branch.id === id)?.name ?? 'Branch'
  const scoped = inventory.items.filter(item => admin.branchId === 'all' || item.branchId === admin.branchId)
  const low = scoped.filter(item => item.status === 'active' && item.stock <= item.reorder)
  const match = (item: InventoryItem) => `${item.name} ${item.code} ${item.supplier} ${branchName(item.branchId)}`.toLowerCase().includes(query.trim().toLowerCase())
  const rows = scoped.filter(item => match(item) && (level === 'all' || low.some(entry => entry.id === item.id)))
  const itemById = new Map(scoped.map(item => [item.id, item]))
  const ledger = inventory.movements.filter(entry => { const item = itemById.get(entry.itemId); return item && match(item) && (!ledgerItem || entry.itemId === ledgerItem) })
  const branches = admin.state.branches.filter(branch => branch.status === 'Active' || branch.id === editing?.branchId).filter(branch => admin.branchId === 'all' || branch.id === admin.branchId)
  const itemColumns: Column<InventoryItem>[] = [
    { key: 'name', label: 'Stock item', sortValue: row => row.name, render: row => <Link className="admin-record-link" to={`/inventory/${row.id}`}><strong>{row.name}</strong><small>{row.code}</small></Link> },
    { key: 'branch', label: 'Branch', render: row => branchName(row.branchId) },
    { key: 'stock', label: 'Stock / threshold', sortValue: row => row.stock, render: row => <span className="admin-cell-stack"><strong>{row.stock} {row.unit}</strong><small>Low at {row.reorder}</small></span> },
    { key: 'cost', label: 'Unit cost', render: row => money(row.costPaise / 100) },
    { key: 'level', label: 'Level', render: row => <StatusBadge status={row.status === 'inactive' ? 'Inactive' : row.stock <= row.reorder ? 'Low stock' : 'Active'} /> },
    { key: 'actions', label: 'Actions', render: row => <div className="inventory-actions"><button type="button" className="admin-text-button" onClick={() => { setLedgerItem(row.id); setView('ledger') }}>Ledger</button><button type="button" className="admin-text-button" onClick={() => setMoving(row)} disabled={row.status === 'inactive'}>Stock In/Out</button><button type="button" className="admin-text-button" onClick={() => setEditing(row)}>Edit</button></div> },
  ]
  const ledgerColumns: Column<InventoryMovement>[] = [
    { key: 'date', label: 'When', render: row => displayDate(row.at) },
    { key: 'item', label: 'Item / branch', render: row => <span className="admin-cell-stack"><strong>{itemById.get(row.itemId)?.name}</strong><small>{branchName(itemById.get(row.itemId)?.branchId ?? '')}</small></span> },
    { key: 'movement', label: 'Movement', render: row => <span className="admin-cell-stack"><strong>{row.type === 'receipt' ? 'Stock In' : row.type === 'consumption' ? 'Stock Out' : row.type === 'opening' ? 'Opening' : 'Count'} · {row.delta > 0 ? '+' : ''}{row.delta}</strong><small>{row.requestId.slice(0, 8)}</small></span> },
    { key: 'balance', label: 'Closing stock', render: row => `${row.balance} ${itemById.get(row.itemId)?.unit ?? ''}` },
    { key: 'reason', label: 'Reason', render: row => row.reason },
    { key: 'actor', label: 'Recorded by', render: row => <span title={row.recordedBy}>{row.recordedBy.slice(0, 8)}</span> },
  ]
  return <>
    <PageHeading eyebrow="INVENTORY" title="Inventory" description="Live branch stock, low stock signals and an auditable movement ledger." actions={<Button onClick={() => setEditing(null)} disabled={!branches.length}>Add Item</Button>} />
    <div className="admin-metrics four-metrics"><MetricCard label="Stock items" value={scoped.length} note="Current branch scope" icon="list" /><MetricCard label="Low stock" value={low.length} note="Active items at or below threshold" icon="checkCircle" tone="pink" /><MetricCard label="Estimated stock value" value={money(scoped.reduce((sum, item) => sum + item.stock * item.costPaise / 100, 0))} note="Current cost × balance" icon="coins" tone="green" /><MetricCard label="Movement entries" value={inventory.movements.filter(entry => itemById.has(entry.itemId)).length} note="Recorded history" icon="filter" /></div>
    {inventory.error && <p role="alert" className="admin-form-error">{inventory.error} <button type="button" onClick={() => void inventory.refresh()}>Retry</button></p>}
    {inventory.loading && <AdminSkeleton variant="table" />}
    <Panel title={view === 'stock' ? 'Branch stock' : 'Movement ledger'} description={view === 'stock' ? `${rows.length} matching items` : `${ledger.length} recorded movements`} action={<div className="inventory-actions"><Button variant={view === 'stock' ? 'primary' : 'secondary'} onClick={() => setView('stock')}>Stock</Button><Button variant={view === 'ledger' ? 'primary' : 'secondary'} onClick={() => setView('ledger')}>Movement ledger</Button></div>}>
      <div className="admin-toolbar inventory-toolbar"><SearchBox value={query} onChange={setQuery} label="Search inventory" />{view === 'stock' ? <select aria-label="Inventory level" value={level} onChange={event => setLevel(event.target.value as typeof level)}><option value="all">All stock</option><option value="low">Low stock</option></select> : <select aria-label="Ledger item" value={ledgerItem ?? ''} onChange={event => setLedgerItem(event.target.value || null)}><option value="">All items</option>{scoped.map(item => <option key={item.id} value={item.id}>{item.name} · {branchName(item.branchId)}</option>)}</select>}</div>
      {view === 'stock' ? <DataTable rows={rows} columns={itemColumns} label="Inventory items" /> : <DataTable rows={ledger} columns={ledgerColumns} label="Inventory movement ledger" />}
    </Panel>
    {editing !== undefined && <InventoryItemDialog admin item={editing} branches={branches} initialBranch={admin.branchId === 'all' ? branches[0]?.id ?? '' : admin.branchId} onClose={() => setEditing(undefined)} onSaved={inventory.refresh} />}
    {moving && <InventoryMovementDialog admin item={moving} onClose={() => setMoving(null)} onSaved={inventory.refresh} />}
  </>
}
