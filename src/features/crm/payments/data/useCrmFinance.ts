import { useCallback, useEffect, useState } from 'react'
import type { PaymentMethod, Refund } from '@/types/admin'
import { getSupabaseClient } from '@/lib/supabase/client'

export interface CrmFinancePayment {
  id: string; orderId: string; customerId: string; branchId: string; createdAt: string
  purpose: string; method: PaymentMethod; status: 'Pending' | 'Succeeded' | 'Failed' | 'Cancelled'
  amount: number; reference: string
}
type PaymentRow = {
  id: string; created_at: string; customer_id: string; branch_id: string; order_id: string | null
  purpose: string; method: string; status: string; amount_paise: number; external_reference: string | null
  original_payment_id: string | null; refund_destination: string | null; reason: string | null
}
const methods: Record<string, PaymentMethod> = { cash: 'Cash', upi: 'UPI', card: 'Card', bank_transfer: 'Bank transfer', wallet: 'Wallet' }
const statuses: Record<string, CrmFinancePayment['status']> = { pending: 'Pending', succeeded: 'Succeeded', failed: 'Failed', cancelled: 'Cancelled' }
const purposes: Record<string, string> = { order: 'Order', wallet_top_up: 'Wallet top-up', wallet_dues_settlement: 'Wallet dues settlement' }

async function readCrmFinance(): Promise<{ payments: CrmFinancePayment[]; refunds: Refund[] }> {
  const client = getSupabaseClient()
  const { data: auth, error: authError } = await client.auth.getSession()
  if (authError) throw authError
  if (!auth.session) throw new Error('Your CRM session has expired. Sign in again to view payments.')
  const payments: CrmFinancePayment[] = [], refunds: Refund[] = []
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await client.from('payments')
      .select('id,created_at,customer_id,branch_id,order_id,purpose,method,status,amount_paise,external_reference,original_payment_id,refund_destination,reason')
      .order('created_at', { ascending: false }).order('id', { ascending: false }).range(offset, offset + 499)
    if (error) throw error
    const page = (data ?? []) as PaymentRow[]
    for (const row of page) {
      if (row.purpose === 'refund') {
        if (row.status === 'succeeded') refunds.push({ id: row.id, paymentId: row.original_payment_id ?? row.id,
          orderId: row.order_id ?? '', customerId: row.customer_id, branchId: row.branch_id,
          amount: Number(row.amount_paise) / 100, destination: row.refund_destination === 'original_method' ? 'Original method' : 'Wallet',
          reason: row.reason ?? 'Refund', createdAt: row.created_at })
        continue
      }
      const method = methods[row.method], status = statuses[row.status]
      if (!method || !status) continue
      payments.push({ id: row.id, orderId: row.order_id ?? '', customerId: row.customer_id, branchId: row.branch_id,
        createdAt: row.created_at, purpose: purposes[row.purpose] ?? row.purpose, method, status,
        amount: Number(row.amount_paise) / 100, reference: row.external_reference ?? row.id })
    }
    if (page.length < 500) break
  }
  const { data: current, error } = await client.auth.getSession()
  if (error || current.session?.user.id !== auth.session.user.id) throw new Error('CRM session changed. Refresh payments.')
  return { payments, refunds }
}

export function useCrmFinance() {
  const [payments, setPayments] = useState<CrmFinancePayment[]>([])
  const [refunds, setRefunds] = useState<Refund[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const refresh = useCallback(async () => {
    try { const rows = await readCrmFinance(); setPayments(rows.payments); setRefunds(rows.refunds); setError(''); return true }
    catch (problem) { setPayments([]); setRefunds([]); setError(problem instanceof Error ? problem.message : 'Unable to read branch payment records.'); return false }
    finally { setLoading(false) }
  }, [])
  useEffect(() => {
    let active = true
    let timer: number | undefined
    const update = () => { if (active) { window.clearTimeout(timer); timer = window.setTimeout(() => { if (active) void refresh() }, 150) } }
    void refresh()
    const client = getSupabaseClient()
    const channel = client.channel('crm-finance-live').on('postgres_changes', { event: '*', schema: 'public', table: 'crm_order_live_updates' }, update).subscribe()
    const interval = window.setInterval(() => { if (document.visibilityState === 'visible') update() }, 30000)
    return () => { active = false; window.clearTimeout(timer); window.clearInterval(interval); void client.removeChannel(channel) }
  }, [refresh])
  return { payments, refunds, loading, error, refresh }
}
