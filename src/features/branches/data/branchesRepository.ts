import { getSupabaseClient } from '@/lib/supabase/client'
import type { AdminBranch } from '@/types/admin'
interface BranchRow {
  id: string; code: string; name: string; city: string; state: string; city_id: string; area: string; address: string
  manager: string; phone_e164: string; support_email: string | null; latitude: number | null; longitude: number | null; service_radius_km: number | null
  updated_at: string; ownership_type: string | null; franchise_legal_name: string | null
  opening_hours: Record<string, { opens: string; closes: string }[]> | null
  royalty_rate_bps: number | null; gstin: string | null; opened_on: string | null; created_at: string; is_active: boolean
}
export async function readBranches(): Promise<AdminBranch[]> {
  const { data, error } = await getSupabaseClient().rpc('branch_directory')
  if (error) throw error
  return (data ?? []).map((row: BranchRow): AdminBranch => {
    const firstWindow = Object.entries(row.opening_hours ?? {}).sort(([left], [right]) => Number(left) - Number(right)).flatMap(([, windows]) => windows)[0]
    return {
      id: row.id, code: row.code, name: row.name, city: row.city, cityState: row.state, cityId: row.city_id,
      area: row.area, address: row.address, manager: row.manager || 'Unassigned',
      latitude: row.latitude ?? undefined, longitude: row.longitude ?? undefined,
      serviceRadiusKm: Number(row.service_radius_km ?? 5),
      phone: String(row.phone_e164 ?? '').replace(/^\+91/, ''), email: row.support_email ?? '',
      updatedAt: row.updated_at,
      opensAt: firstWindow?.opens.slice(0, 5) ?? '09:00', closesAt: firstWindow?.closes.slice(0, 5) ?? '21:00',
      ownership: row.ownership_type === 'franchise' ? 'Franchise' : 'Company owned',
      franchiseOwner: row.franchise_legal_name ?? '', royalty: Number(row.royalty_rate_bps ?? 0) / 100,
      gst: row.gstin ?? '', openedOn: row.opened_on ?? String(row.created_at).slice(0, 10),
      status: row.is_active ? 'Active' : 'Paused',
    }
  })
}

export async function persistBranch(branch: AdminBranch) {
  const { error } = await getSupabaseClient().rpc('save_crm_branch', { p_input: branch })
  if (error) throw error
}
export async function deleteBranch(branch: AdminBranch) {
  const { error } = await getSupabaseClient().rpc('delete_crm_branch', { p_id: branch.id, p_updated_at: branch.updatedAt })
  if (error) throw error
}
export const branchProblem = (error: unknown) => {
  const problem = error as { code?: string; message?: string }
  return problem.code === '23503' ? 'This branch has linked records. Keep it paused to preserve its history.'
    : problem.code === '42501' ? 'Your account cannot manage branches.'
    : problem.message || 'Unable to save branches. Check your connection and retry.'
}
