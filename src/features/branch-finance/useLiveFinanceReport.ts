import { useEffect, useState } from 'react'
import { getSupabaseClient } from '@/lib/supabase/client'
import { loadFinanceEntries, type LiveFinanceEntry } from './liveFinance'
import { registerAdminRefresh } from '@/features/admin/context/adminRefreshRegistry'

export function useLiveFinanceReport() {
  const [entries, setEntries] = useState<LiveFinanceEntry[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    async function refresh() {
      try { const data = await loadFinanceEntries(); if (active) { setEntries(data); setError('') }; return true }
      catch (problem) { if (active) setError(problem instanceof Error ? problem.message : 'Finance records unavailable.'); return false }
    }
    const unregister = registerAdminRefresh(() => refresh())
    void refresh()
    const client = getSupabaseClient()
    const channel = client.channel('finance-report-expenses').on('postgres_changes', { event: '*', schema: 'public', table: 'expenses' }, () => void refresh()).subscribe()
    const visible = () => { if (document.visibilityState === 'visible') void refresh() }
    document.addEventListener('visibilitychange', visible)
    return () => { active = false; unregister(); document.removeEventListener('visibilitychange', visible); void client.removeChannel(channel) }
  }, [])
  return { entries, error }
}
