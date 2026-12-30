import { useCallback, useEffect, useRef, useState } from 'react'
import { getSupabaseClient } from '@/lib/supabase/client'
import { registerAdminRefresh } from '@/features/admin/context/adminRefreshRegistry'

export interface StaffRole {
  id: string
  name: string
  code: string
}

export interface StaffRecord {
  id: string
  profile_id: string | null
  name: string
  phone: string | null
  email: string | null
  branch_id: string | null
  role_id: string
  role: string
  role_code: string
  draft: boolean
  registry: boolean
  can_manage: boolean
  can_delete: boolean
  pin_enabled?: boolean
  status: string
  salary: number | null
  joined_on: string | null
  updated_at: string
}

export function useStaffDirectory() {
  const [state, setState] = useState({
    rows: [] as StaffRecord[],
    roles: [] as StaffRole[],
    loading: true,
    error: '',
  })
  const generation = useRef(0)
  const load = useCallback(async () => {
    const request = ++generation.current
    setState(previous => ({ ...previous, loading: true, error: '' }))
    try {
      const client = getSupabaseClient()
      const [directory, roles] = await Promise.all([
        client.rpc('admin_staff_management_directory'),
        client.from('roles').select('id,name,code')
          .eq('status', 'active').eq('is_system_protected', false).order('name'),
      ])
      if (directory.error) throw directory.error
      if (roles.error) throw roles.error
      if (request === generation.current) setState({
        rows: directory.data as StaffRecord[],
        roles: roles.data as StaffRole[],
        loading: false,
        error: '',
      })
      return true
    } catch {
      if (request === generation.current) setState({ rows: [], roles: [], loading: false, error: 'Unable to load staff from Supabase.' })
      return false
    }
  }, [])
  useEffect(() => {
    void load()
    const unregister = registerAdminRefresh(load)
    return () => { unregister(); generation.current++ }
  }, [load])

  return { ...state, reload: load }
}

async function staffCommand(request: Record<string, string | null>) {
  const { error } = await getSupabaseClient().rpc('manage_admin_staff', { p_request: request })
  if (error?.code === '23505') throw new Error('This mobile number is already registered or reserved by an invitation.')
  if (error) throw new Error(error.message)
}

export async function saveStaffRecord(input: {
  name: string
  mobile: string
  branchId: string
  role: StaffRole
  email: string
  pin?: string
  draft: StaffRecord | null
}) {
  if (input.draft && !input.draft.registry) {
    await staffCommand({
      action: 'edit', id: input.draft.id, updated_at: input.draft.updated_at, name: input.name.trim(),
    })
    return null
  }
  const mobile = input.mobile.trim().replace(/[\s()-]/g, '').replace(/^\+91/, '')
  if (!/^[6-9]\d{9}$/.test(mobile)) throw new Error('Enter a valid 10-digit Indian mobile number.')
  const phone = `+91${mobile}`
  if (input.role.code === 'rider') {
    const { error } = await getSupabaseClient().functions.invoke('rider-pin-auth', {
      body: {
        action: 'save', name: input.name.trim(), mobile: phone, branch_id: input.branchId,
        id: input.draft?.id ?? null, updated_at: input.draft?.updated_at ?? null,
        pin: input.pin || undefined,
      },
    })
    if (error) {
      const response = (error as { context?: unknown }).context
      const body = response instanceof Response ? await response.json().catch(() => null) : null
      throw new Error(typeof body?.error === 'string' ? body.error : 'Unable to save the rider account.')
    }
    return phone
  }
  await staffCommand({
    action: input.draft ? 'edit' : 'add',
    id: input.draft?.id ?? null,
    name: input.name.trim(),
    phone,
    branch_id: input.branchId,
    role_id: input.role.id,
    email: input.role.code === 'rider' ? null : input.email.trim(),
    updated_at: input.draft?.updated_at ?? null,
  })
  return phone
}

export async function provisionAdminStaffAccount(input: {
  name: string; mobile: string; email: string; branchId: string; roleId: string
  password: string; reason: string
}) {
  const compact = input.mobile.trim().replace(/[\s()-]/g, '')
  const digits = compact.replace(/^(?:\+91|91)/, '')
  if (!/^[6-9]\d{9}$/.test(digits)) throw new Error('Enter a valid 10-digit Indian mobile number.')
  const mobile = `+91${digits}`
  if (input.password.length < 12 || input.password.length > 72 || !/[A-Za-z]/.test(input.password) || !/[0-9]/.test(input.password)) {
    throw new Error('Use a 12–72 character password with at least one letter and number.')
  }
  if (input.reason.trim().length < 3) throw new Error('Enter an audit reason for creating this account.')
  const { data, error } = await getSupabaseClient().functions.invoke('admin-staff-accounts', {
    body: { name: input.name.trim(), email: input.email.trim().toLowerCase(), phone: mobile,
      branch_id: input.branchId, role_id: input.roleId, password: input.password, reason: input.reason.trim() },
  })
  if (error || data?.error) {
    const response = (error as { context?: unknown } | null)?.context
    const body = response instanceof Response ? await response.json().catch(() => null) : null
    throw new Error(typeof body?.error === 'string' ? body.error : data?.error || 'Unable to provision the Admin staff account.')
  }
}

export type StaffRecordAction = 'activate' | 'deactivate' | 'delete'

export function changeStaffRecord(row: StaffRecord, action: StaffRecordAction) {
  return staffCommand({ id: row.id, updated_at: row.updated_at, action })
}
