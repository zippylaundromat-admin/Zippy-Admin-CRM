import { useCallback, useEffect, useRef, useState } from 'react'
import { getSupabaseClient } from '@/lib/supabase/client'
import { registerAdminRefresh } from '@/features/admin/context/adminRefreshRegistry'

export interface RoleGrant { workspace: 'admin' | 'crm' | 'partner'; module: string; action: string }
export interface AccessRole {
  id: string; code: string; name: string; description: string; status: 'active' | 'inactive'
  is_system_protected: boolean; updated_at: string; grants: RoleGrant[]
}
export const canEditAdminRole = (role: AccessRole) => !role.is_system_protected && role.code !== 'rider'
  && role.grants.length > 0 && role.grants.every(grant => grant.workspace === 'admin')
type RoleRow = Omit<AccessRole, 'grants'>
type GrantRow = RoleGrant & { role_id: string }

async function readPages<T>(table: 'roles' | 'role_permissions', columns: string): Promise<T[]> {
  const client = getSupabaseClient(), rows: T[] = []
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await client.from(table).select(columns).order('id').range(offset, offset + 499)
    if (error) throw error
    const page = (data ?? []) as T[]
    rows.push(...page)
    if (page.length < 500) return rows
  }
}

export function useAccessRoles() {
  const [roles, setRoles] = useState<AccessRole[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const generation = useRef(0)
  const refresh = useCallback(async () => {
    const request = ++generation.current
    try {
      const [roleRows, grantRows] = await Promise.all([
        readPages<RoleRow>('roles', 'id,code,name,description,status,is_system_protected,updated_at'),
        readPages<GrantRow>('role_permissions', 'id,role_id,workspace,module,action'),
      ])
      if (request === generation.current) {
        setRoles(roleRows.map(row => ({ ...row, grants: grantRows.filter(grant => grant.role_id === row.id).map(({ workspace, module, action }) => ({ workspace, module, action })) })).sort((a, b) => Number(b.is_system_protected) - Number(a.is_system_protected) || a.name.localeCompare(b.name)))
        setError('')
      }
      return true
    } catch (problem) {
      if (request === generation.current) { setRoles([]); setError(problem instanceof Error ? problem.message : 'Unable to load roles.') }
      return false
    } finally { if (request === generation.current) setLoading(false) }
  }, [])
  useEffect(() => {
    let timer: number | undefined
    const schedule = () => { window.clearTimeout(timer); timer = window.setTimeout(() => { void refresh() }, 150) }
    void refresh()
    const unregister = registerAdminRefresh(refresh)
    const client = getSupabaseClient()
    const channel = client.channel('admin-access-roles')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'roles' }, schedule)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'role_permissions' }, schedule)
      .subscribe()
    return () => { unregister(); generation.current++; window.clearTimeout(timer); void client.removeChannel(channel) }
  }, [refresh])
  return { roles, loading, error, refresh }
}

export async function saveAccessRole(input: { role: AccessRole | null; code: string; name: string; description: string; status: AccessRole['status']; grants: RoleGrant[]; reason: string }) {
  if (input.role && !canEditAdminRole(input.role)) throw new Error('This protected or cross-workspace role cannot be changed here.')
  if (input.grants.some(grant => grant.workspace !== 'admin') || input.role?.grants.some(grant => grant.workspace !== 'admin')) throw new Error('Roles used by CRM or Partner cannot be changed from Admin Roles.')
  const code = input.code.trim().toLowerCase(), name = input.name.trim(), reason = input.reason.trim()
  if (!/^[a-z][a-z0-9_]*$/.test(code) || name.length < 2 || name.length > 80 || reason.length < 3) throw new Error('Check the role code, name and audit reason.')
  if (!input.grants.length) throw new Error('Choose at least one permission.')
  const { error } = await getSupabaseClient().rpc('save_access_role', { p_request: {
    ...(input.role ? { role_id: input.role.id, expected_updated_at: input.role.updated_at } : {}),
    code, name, description: input.description.trim(), status: input.status, permissions: input.grants, reason,
  }, p_request_id: crypto.randomUUID() })
  if (error) throw new Error(error.code === '40001' ? 'This role changed. Refresh and review it before saving.' : error.message)
}
