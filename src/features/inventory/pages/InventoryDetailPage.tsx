import { AdminSkeleton } from '@/components/admin/Primitives'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { PageHeading, Panel, DetailList, StatusBadge, EmptyState } from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { Button } from '@/components/ui/Button'
import { displayDate, money } from '@/utils/date'
import { InventoryItemDialog, InventoryMovementDialog } from '../components/InventoryDialogs'
import { useInventory } from '../data/useInventory'
import type { InventoryMovement } from '../data/inventoryRepository'

export function InventoryDetailPage() {
  const { id } = useParams<'id'>(), admin = useAdmin(), inventory = useInventory()
  const [edit, setEdit] = useState(false), [move, setMove] = useState(false)
  const item = inventory.items.find(row => row.id === id && (admin.branchId === 'all' || row.branchId === admin.branchId))
  if (inventory.loading && !item) return <AdminSkeleton variant="detail" />
  if (inventory.error && !item) return <p role="alert" className="admin-form-error">{inventory.error} <button type="button" onClick={() => void inventory.refresh()}>Retry</button></p>
  if (!item) return <EmptyState as="h1" title="This stock item isn’t available in your branch scope." action={<AdminBackButton to="/inventory">Back to inventory</AdminBackButton>} />
  const branch = admin.state.branches.find(row => row.id === item.branchId)
  const ledger = inventory.movements.filter(row => row.itemId === item.id)
  const columns: Column<InventoryMovement>[] = [
    { key: 'at', label: 'Date / time', render: row => displayDate(row.at) },
    { key: 'type', label: 'Movement', render: row => `${row.type === 'receipt' ? 'Stock In' : row.type === 'consumption' ? 'Stock Out' : row.type === 'opening' ? 'Opening' : 'Count'} · ${row.delta > 0 ? '+' : ''}${row.delta} ${item.unit}` },
    { key: 'balance', label: 'Closing stock', render: row => `${row.balance} ${item.unit}` },
    { key: 'reason', label: 'Reason / reference', render: row => <span className="admin-cell-stack"><strong>{row.reason}</strong><small title={row.requestId}>{row.requestId.slice(0, 8)} · by <span title={row.recordedBy}>{row.recordedBy.slice(0, 8)}</span></small></span> },
  ]
  return <>
    <AdminBackButton to="/inventory">Back to inventory</AdminBackButton>
    <PageHeading eyebrow={`INVENTORY · ${item.code}`} title={item.name} description="Live stock and the complete movement history for this branch item." actions={<><StatusBadge status={item.status === 'inactive' ? 'Inactive' : item.stock <= item.reorder ? 'Low stock' : 'Active'} /><Button variant="secondary" onClick={() => setEdit(true)}>Edit Item</Button><Button onClick={() => setMove(true)} disabled={item.status === 'inactive'}>Stock In/Out</Button></>} />
    <Panel title="Item details"><DetailList items={[[ 'Branch', branch?.name ?? 'Branch' ], [ 'Code', item.code ], [ 'Unit', item.unit ], [ 'Current stock', `${item.stock} ${item.unit}` ], [ 'Low stock threshold', `${item.reorder} ${item.unit}` ], [ 'Unit cost', money(item.costPaise / 100) ], [ 'Supplier', item.supplier ], [ 'Status', item.status === 'active' ? 'Active' : 'Inactive' ]]} /></Panel>
    <Panel title="Movement ledger" description={`${ledger.length} recorded movements`}><DataTable rows={ledger} columns={columns} label="Item movement ledger" /></Panel>
    {edit && <InventoryItemDialog admin item={item} branches={[{ id: item.branchId, name: branch?.name ?? 'Branch' }]} initialBranch={item.branchId} onClose={() => setEdit(false)} onSaved={inventory.refresh} />}
    {move && <InventoryMovementDialog admin item={item} onClose={() => setMove(false)} onSaved={inventory.refresh} />}
  </>
}
