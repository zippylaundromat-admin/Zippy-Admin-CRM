import { getSupabaseClient } from '@/lib/supabase/client'
import type { RecordRow } from '@/features/management/types'

interface MembershipPlanRow {
  id: string; code: string; program_name: string; name: string; benefit: string
  description: string; action_label: string; price_paise: number
  billing_period_months: number; branch_id: string | null; branch_name: string
  starts_at: string; expires_at: string | null; sort_order: number
  is_featured: boolean; is_active: boolean
}

function day(value: string | null) {
  if (!value) return ''
  return new Date(value).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
}

export async function readMembershipPlans(): Promise<RecordRow[]> {
  const plans = new Map<string, MembershipPlanRow>()
  let after: string | null = null
  for (;;) {
    const { data, error } = await getSupabaseClient().rpc('admin_membership_plan_directory', { p_after_id: after })
    if (error) throw error
    if (!Array.isArray(data)) throw new Error('Invalid membership plan response.')
    const page = data as MembershipPlanRow[]
    for (const row of page) plans.set(row.id, row)
    if (page.length < 200) break
    const next = page[page.length - 1]!.id
    if (next === after) throw new Error('Invalid membership plan cursor.')
    after = next
  }
  return [...plans.values()].sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name)).map(row => ({
    id: row.id, code: row.code, programName: row.program_name, name: row.name,
    benefit: row.benefit, description: row.description, actionLabel: row.action_label,
    price: Number(row.price_paise) / 100, months: row.billing_period_months,
    branchId: row.branch_id ?? 'all', branchName: row.branch_name,
    starts: day(row.starts_at), ends: day(row.expires_at), startsAt: row.starts_at,
    expiresAt: row.expires_at ?? '', sortOrder: row.sort_order,
    featured: row.is_featured, status: row.is_active ? 'Active' : 'Inactive',
  }))
}

export async function saveMembershipPlan(input: RecordRow) {
  const date = (value: unknown, end = false) => value
    ? `${String(value)}T${end ? '23:59:59.999' : '00:00:00'}+05:30`
    : null
  const request = {
    id: input.id, code: String(input['code']).trim().toUpperCase(),
    program_name: String(input['programName']).trim(), name: String(input['name']).trim(),
    benefit: String(input['benefit']).trim(), description: String(input['description']).trim(),
    action_label: String(input['actionLabel']).trim(), price_paise: Math.round(Number(input['price']) * 100),
    billing_period_months: Math.round(Number(input['months']) || 1),
    branch_id: String(input['branchId'] || 'all'), starts_at: input['startsAt'] || date(input['starts']),
    expires_at: input['expiresAt'] || date(input['ends'], true), sort_order: Math.round(Number(input['sortOrder']) || 0),
    is_featured: Boolean(input['featured']), is_active: String(input['status']) === 'Active',
  }
  const { error } = await getSupabaseClient().rpc('save_admin_membership_plan', { p_input: request })
  if (error) throw error
}

export async function deleteMembershipPlan(id: string) {
  const { error } = await getSupabaseClient().rpc('delete_admin_membership_plan', { p_plan_id: id })
  if (error) throw error
}

export function membershipPlanStatus(row: RecordRow) {
  if (row['status'] !== 'Active') return 'Inactive'
  const now = Date.now()
  const starts = new Date(String(row['startsAt'] || `${row['starts']}T00:00:00+05:30`)).getTime()
  const ends = row['expiresAt'] ? new Date(String(row['expiresAt'])).getTime() : row['ends'] ? new Date(`${row['ends']}T23:59:59.999+05:30`).getTime() : Infinity
  if (ends <= now) return 'Expired'
  if (starts > now) return 'Scheduled'
  return 'Active'
}
