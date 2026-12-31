import { getSupabaseClient } from '@/lib/supabase/client'
import type { RecordRow } from '@/features/management/types'
interface CouponRow {
  id: string; code: string; title: string; starts_at: string; expires_at: string
  discount_type: 'percentage' | 'fixed'; discount_amount_paise: number | null
  discount_rate_bps: number | null; minimum_subtotal_paise: number
  maximum_discount_paise: number | null; total_use_limit: number | null
  is_active: boolean; scopes: { branch_id: string | null; service_id: string | null }[]
  used: number; created_at: string
}
function istDate(value: string) {
  return new Date(new Date(value).getTime() + 330 * 60_000).toISOString().slice(0, 10)
}
export async function readOffers(): Promise<RecordRow[]> {
  const coupons = new Map<string, CouponRow>()
  let after: string | null = null
  for (;;) {
    const { data, error } = await getSupabaseClient().rpc('admin_offer_directory', { p_after_id: after })
    if (error) throw error
    if (!Array.isArray(data)) throw new Error('Invalid offer directory response.')
    const page = data as CouponRow[]
    for (const row of page) coupons.set(row.id, row)
    if (page.length < 200) break
    const next = page[page.length - 1]!.id
    if (next === after) throw new Error('Invalid offer directory cursor.')
    after = next
  }
  return [...coupons.values()].sort((a, b) => b.created_at.localeCompare(a.created_at)).map(row => ({
    id: row.id, name: row.title, code: row.code,
    branchId: row.scopes.some(scope => scope.branch_id === null) || new Set(row.scopes.map(scope => scope.branch_id)).size !== 1 ? 'all' : row.scopes[0]!.branch_id!,
    kind: row.discount_type === 'percentage' ? 'Percentage' : 'Fixed INR',
    value: row.discount_type === 'percentage' ? Number(row.discount_rate_bps ?? 0) / 100 : Number(row.discount_amount_paise ?? 0) / 100,
    minimum: Number(row.minimum_subtotal_paise) / 100,
    cap: Number(row.maximum_discount_paise ?? row.discount_amount_paise ?? 0) / 100,
    starts: istDate(row.starts_at), ends: istDate(new Date(new Date(row.expires_at).getTime() - 1).toISOString()),
    startsAt: row.starts_at, expiresAt: row.expires_at, uncapped: row.maximum_discount_paise == null,
    limit: row.total_use_limit ?? 0, used: Number(row.used ?? 0),
    status: row.is_active ? 'Active' : 'Inactive',
  }))
}
export async function saveOffer(input: RecordRow) {
  const fixed = String(input['kind']) === 'Fixed INR'
  const date = (value: unknown, end = false) => `${String(value)}T${end ? '23:59:59.999' : '00:00:00'}+05:30`
  const request = {
    id: input.id, title: String(input['name']).trim(), code: String(input['code']).trim().toUpperCase(),
    branch_id: String(input['branchId'] || 'all'), discount_type: fixed ? 'fixed' : 'percentage',
    discount_value: Number(input['value']), minimum_subtotal_paise: Math.round(Number(input['minimum']) * 100),
    maximum_discount_paise: fixed || Number(input['cap']) === 0 ? null : Math.round(Number(input['cap']) * 100),
    starts_at: input['startsAt'] && istDate(String(input['startsAt'])) === input['starts'] ? input['startsAt'] : date(input['starts']),
    expires_at: input['expiresAt'] && istDate(new Date(new Date(String(input['expiresAt'])).getTime() - 1).toISOString()) === input['ends'] ? input['expiresAt'] : date(input['ends'], true),
    total_use_limit: Number(input['limit']) > 0 ? Number(input['limit']) : null,
    is_active: String(input['status']) === 'Active',
  }
  const { error } = await getSupabaseClient().rpc('save_admin_coupon', { p_input: request })
  if (error) throw error
}
export async function deleteOffer(id: string) {
  const { error } = await getSupabaseClient().rpc('delete_admin_coupon', { p_coupon_id: id })
  if (error) throw error
}
export function offerStatus(row: RecordRow) {
  if (row['status'] !== 'Active') return 'Inactive'
  const now = Date.now()
  const starts = new Date(String(row['startsAt'] || `${row['starts']}T00:00:00+05:30`)).getTime()
  const ends = new Date(String(row['expiresAt'] || `${row['ends']}T23:59:59.999+05:30`)).getTime()
  if (ends <= now) return 'Expired'
  if (starts > now) return 'Scheduled'
  if (Number(row['limit']) > 0 && Number(row['used']) >= Number(row['limit'])) return 'Exhausted'
  return 'Active'
}
