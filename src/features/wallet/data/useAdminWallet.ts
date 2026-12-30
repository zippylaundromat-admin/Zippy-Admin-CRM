import { useCallback, useEffect, useState } from 'react'
import { getSupabaseClient } from '@/lib/supabase/client'
import { registerAdminRefresh } from '@/features/admin/context/adminRefreshRegistry'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { readCrmWalletEntries, type WalletEntry, type WalletHold } from '@/features/crm/wallet/data/crmWalletRepository'

export function useAdminWallet() {
  const admin = useAdmin()
  const [entries, setEntries] = useState<WalletEntry[]>([])
  const [holds, setHolds] = useState<WalletHold[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const refresh = useCallback(async () => {
    try {
      const result = await readCrmWalletEntries()
      setEntries(result.entries); setHolds(result.holds); setError('')
      return true
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Unable to load wallet ledger.')
      return false
    } finally { setLoading(false) }
  }, [])
  useEffect(() => {
    const unregister = registerAdminRefresh(refresh)
    let active = true, timer: number | undefined
    const update = () => { if (active) { window.clearTimeout(timer); timer = window.setTimeout(() => { if (active) { void refresh(); void admin.refreshOrders({ silent: true }) } }, 150) } }
    void refresh()
    const client = getSupabaseClient()
    const channel = client.channel('admin-wallet-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_order_live_updates' }, update)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'customer_balance_entries' }, update).subscribe()
    const interval = window.setInterval(() => { if (document.visibilityState === 'visible') update() }, 30000)
    return () => { active = false; unregister(); window.clearTimeout(timer); window.clearInterval(interval); void client.removeChannel(channel) }
  }, [refresh, admin.refreshOrders])
  return { entries, holds, loading, error, refresh }
}
