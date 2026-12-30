import { useCallback, useEffect, useState } from 'react'
import { getSupabaseClient } from '@/lib/supabase/client'
import { registerAdminRefresh } from '@/features/admin/context/adminRefreshRegistry'

interface StatementRow { id: string; branch_id: string; period_month: string; amount_due_paise: number; status: string }
interface ReceiptRow { id: string; statement_id: string; amount_paise: number; reverses_receipt_id: string | null }
export interface RoyaltyReportRow { id: string; branchId: string; month: string; amount: number; paid: number; status: string }

async function readPages<T>(table: 'royalty_statements' | 'royalty_receipts', columns: string): Promise<T[]> {
  const client = getSupabaseClient()
  const all: T[] = []
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await client.from(table).select(columns).order('id').range(offset, offset + 499)
    if (error) throw error
    const page = (data ?? []) as T[]
    all.push(...page)
    if (page.length < 500) return all
  }
}

export function useRoyaltyReport() {
  const [rows, setRows] = useState<RoyaltyReportRow[]>([])
  const [error, setError] = useState('')
  const refresh = useCallback(async () => {
    try {
      const [statements, receipts] = await Promise.all([
        readPages<StatementRow>('royalty_statements', 'id,branch_id,period_month,amount_due_paise,status'),
        readPages<ReceiptRow>('royalty_receipts', 'id,statement_id,amount_paise,reverses_receipt_id'),
      ])
      const paid = new Map<string, number>()
      for (const receipt of receipts) paid.set(receipt.statement_id, (paid.get(receipt.statement_id) ?? 0) + Number(receipt.amount_paise) * (receipt.reverses_receipt_id ? -1 : 1))
      setRows(statements.map(row => ({ id: row.id, branchId: row.branch_id, month: row.period_month.slice(0, 7), amount: Number(row.amount_due_paise) / 100, paid: (paid.get(row.id) ?? 0) / 100, status: row.status })))
      setError('')
      return true
    } catch (problem) {
      setRows([])
      setError(problem instanceof Error ? problem.message : 'Royalty records unavailable.')
      return false
    }
  }, [])
  useEffect(() => {
    let timer: number | undefined
    const schedule = () => { window.clearTimeout(timer); timer = window.setTimeout(() => { void refresh() }, 150) }
    void refresh()
    const unregister = registerAdminRefresh(refresh)
    const client = getSupabaseClient()
    const channel = client.channel('admin-reports-royalties')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'royalty_statements' }, schedule)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'royalty_receipts' }, schedule)
      .subscribe()
    return () => { unregister(); window.clearTimeout(timer); void client.removeChannel(channel) }
  }, [refresh])
  return { rows, error }
}
