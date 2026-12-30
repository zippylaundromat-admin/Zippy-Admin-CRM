import { useEffect, useId } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { getSupabaseClient } from '@/lib/supabase/client'
import type { AdminOrder } from '@/types/admin'

export function isActiveCrmOrder(order: AdminOrder) {
  return order.status !== 'Delivered' && order.status !== 'Cancelled' && order.status !== 'Rejected'
}

export function useCrmOrderLive(enabled: boolean, orderId?: string) {
  const { refreshOrders } = useAdmin()
  const channelId = useId()
  useEffect(() => {
    if (!enabled) return
    const client = getSupabaseClient()
    let open = true
    let timer: number | undefined
    const refresh = () => {
      if (!open) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => { if (open) void refreshOrders() }, 100)
    }
    const channel = client.channel(`crm-order-tracking:${channelId}`)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'crm_order_live_updates',
        ...(orderId ? { filter: `order_id=eq.${orderId}` } : {}),
      }, refresh)
      .subscribe(status => { if (status === 'SUBSCRIBED') refresh() })
    return () => {
      open = false
      window.clearTimeout(timer)
      void client.removeChannel(channel)
    }
  }, [enabled, orderId, channelId, refreshOrders])
}
