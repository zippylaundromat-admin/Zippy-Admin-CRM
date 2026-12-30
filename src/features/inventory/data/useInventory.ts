import { useCallback, useEffect, useRef, useState } from 'react'
import { readInventory, subscribeInventory, type InventoryItem, type InventoryMovement } from './inventoryRepository'
import { registerAdminRefresh } from '@/features/admin/context/adminRefreshRegistry'

export function useInventory() {
  const [items, setItems] = useState<InventoryItem[]>([])
  const [movements, setMovements] = useState<InventoryMovement[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const generation = useRef(0)
  const refresh = useCallback(async () => {
    const current = ++generation.current
    try {
      const data = await readInventory()
      if (current !== generation.current) return true
      setItems(data.items); setMovements(data.movements); setError('')
      return true
    } catch (problem) {
      if (current === generation.current) setError(problem instanceof Error ? problem.message : 'Unable to load inventory.')
      return false
    } finally {
      if (current === generation.current) setLoading(false)
    }
  }, [])
  useEffect(() => {
    let active = true, timer: number | undefined
    const schedule = () => { if (!active) return; window.clearTimeout(timer); timer = window.setTimeout(() => { if (active) void refresh() }, 120) }
    void refresh()
    const unregister = registerAdminRefresh(() => refresh())
    const unsubscribe = subscribeInventory(schedule)
    const interval = window.setInterval(() => { if (document.visibilityState === 'visible') schedule() }, 30000)
    const visibility = () => { if (document.visibilityState === 'visible') schedule() }
    document.addEventListener('visibilitychange', visibility)
    return () => { active = false; unregister(); generation.current++; window.clearTimeout(timer); window.clearInterval(interval); document.removeEventListener('visibilitychange', visibility); unsubscribe() }
  }, [refresh])
  return { items, movements, loading, error, refresh }
}
