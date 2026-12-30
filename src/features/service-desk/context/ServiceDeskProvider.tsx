import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { getSupabaseClient } from '@/lib/supabase/client'
import type { DeskRecord } from '../types'
import { readServiceDeskRecords } from '../data/serviceDeskRepository'
import { ServiceDeskContext } from './ServiceDeskContext'

export function ServiceDeskProvider({ children }: { children: ReactNode }) {
  const admin = useAdmin()
  const [records, setRecords] = useState<DeskRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const refresh = useCallback(async () => {
    try { setRecords(await readServiceDeskRecords(admin.state.orders, admin.state.customers)); setError('') }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to load Service Desk records.'); setRecords([]) }
    finally { setLoading(false) }
  }, [admin.state.orders, admin.state.customers])
  useEffect(() => { void refresh() }, [refresh])
  useEffect(() => {
    const client = getSupabaseClient()
    const update = () => { void refresh() }
    const channel = client.channel('admin-service-desk-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'support_tickets' }, update)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'support_messages' }, update)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_reviews' }, update)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'referrals' }, update)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'privacy_requests' }, update).subscribe()
    const interval = window.setInterval(() => { if (document.visibilityState === 'visible') update() }, 30000)
    return () => { window.clearInterval(interval); void client.removeChannel(channel) }
  }, [refresh])
  return <ServiceDeskContext.Provider value={{ records, loading, error, refresh }}>{children}</ServiceDeskContext.Provider>
}
