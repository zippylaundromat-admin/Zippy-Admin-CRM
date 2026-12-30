import { getSupabaseClient } from '@/lib/supabase/client'

export interface InventoryItem {
  id: string; branchId: string; code: string; name: string; unit: 'piece' | 'kg' | 'litre'
  reorder: number; costPaise: number; supplier: string; status: 'active' | 'inactive'
  updatedAt: string; stock: number
}
export interface InventoryMovement {
  id: string; itemId: string; type: string; delta: number; counted: number | null
  reason: string; recordedBy: string; at: string; requestId: string; balance: number
}
type ItemRow = { id: string; branch_id: string; code: string; name: string; unit: InventoryItem['unit']; reorder_quantity: number; unit_cost_paise: number; supplier_name: string; status: InventoryItem['status']; updated_at: string }
type MovementRow = { id: string; inventory_item_id: string; movement_type: string; quantity_delta: number; counted_quantity: number | null; reason: string; recorded_by: string; occurred_at: string; request_id: string }

async function allPages<T>(load: (from: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>): Promise<T[]> {
  const all: T[] = []
  for (let from = 0; ; from += 500) {
    const result = await load(from)
    if (result.error) throw new Error(result.error.message)
    const page = (result.data ?? []) as T[]
    all.push(...page)
    if (page.length < 500) return all
  }
}

export async function readInventory(): Promise<{ items: InventoryItem[]; movements: InventoryMovement[] }> {
  const client = getSupabaseClient()
  const [itemRows, movementRows] = await Promise.all([
    allPages<ItemRow>(from => client.from('inventory_items').select('id,branch_id,code,name,unit,reorder_quantity,unit_cost_paise,supplier_name,status,updated_at').order('id').range(from, from + 499)),
    allPages<MovementRow>(from => client.from('inventory_movements').select('id,inventory_item_id,movement_type,quantity_delta,counted_quantity,reason,recorded_by,occurred_at,request_id').order('occurred_at').order('id').range(from, from + 499)),
  ])
  const balances = new Map<string, number>()
  const movements = movementRows.map(row => {
    const balance = Math.round(((balances.get(row.inventory_item_id) ?? 0) + Number(row.quantity_delta)) * 1000) / 1000
    balances.set(row.inventory_item_id, balance)
    return { id: row.id, itemId: row.inventory_item_id, type: row.movement_type, delta: Number(row.quantity_delta), counted: row.counted_quantity === null ? null : Number(row.counted_quantity), reason: row.reason, recordedBy: row.recorded_by, at: row.occurred_at, requestId: row.request_id, balance }
  })
  const items = itemRows.map(row => ({ id: row.id, branchId: row.branch_id, code: row.code, name: row.name, unit: row.unit, reorder: Number(row.reorder_quantity), costPaise: Number(row.unit_cost_paise), supplier: row.supplier_name, status: row.status, updatedAt: row.updated_at, stock: balances.get(row.id) ?? 0 }))
  return { items, movements: movements.reverse() }
}

export async function saveInventoryItem(value: Omit<InventoryItem, 'id' | 'updatedAt' | 'stock'> & { id?: string; updatedAt?: string; opening: number }, requestId: string) {
  const client = getSupabaseClient()
  const { error } = await client.rpc('save_inventory_item', { p_request: {
    ...(value.id ? { item_id: value.id, expected_updated_at: value.updatedAt } : { opening_quantity: value.opening }),
    branch_id: value.branchId, code: value.code.trim().toUpperCase(), name: value.name.trim(), unit: value.unit,
    reorder_quantity: value.reorder, unit_cost_paise: value.costPaise, supplier_name: value.supplier.trim(), status: value.status,
  }, p_request_id: requestId })
  if (error) throw new Error(error.message)
}

export async function recordInventoryMovement(item: InventoryItem, kind: 'receipt' | 'consumption' | 'count', quantity: number, reason: string, requestId: string) {
  const client = getSupabaseClient()
  const { error } = await client.rpc('record_inventory_movement', { p_request: {
    inventory_item_id: item.id, movement_type: kind, quantity, expected_quantity: item.stock, reason: reason.trim(),
  }, p_request_id: requestId })
  if (error) throw new Error(error.message)
}

export function subscribeInventory(onChange: () => void) {
  const client = getSupabaseClient()
  const channel = client.channel('inventory-live-workspace')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory_items' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'inventory_movements' }, onChange)
    .subscribe(status => { if (status === 'SUBSCRIBED') onChange() })
  return () => { void client.removeChannel(channel) }
}
