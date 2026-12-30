import { setDemoSession } from './demoSession'
import { getSupabaseClient } from '@/lib/supabase/client'

export interface AdminSession {
  profileId: string; name: string; email: string; superAdmin: boolean; branchIds: string[]
  grants: { branchId: string | null; module: string; action: string }[]
}
const adminRouteModules: Record<string, string> = {
  dashboard: 'dashboard', orders: 'orders', billing: 'billing', delivery: 'delivery', payments: 'payments',
  wallet: 'wallet', 'service-desk': 'service_desk', branches: 'branches', customers: 'customers',
  catalogue: 'catalog', staff: 'staff', 'attendance-settings': 'staff', inventory: 'inventory',
  expenses: 'expenses', income: 'expenses', offers: 'offers', franchise: 'franchise',
  reports: 'reports', 'staff-accounts': 'staff_accounts', permissions: 'permissions',
  'audit-logs': 'audit', settings: 'settings',
}
export function canViewAdminPath(session: AdminSession, path: string, branchId: string) {
  if (session.superAdmin) return true
  const section = path.split('/').filter(Boolean)[0] ?? 'dashboard'
  const module = section === 'staff' && (/\/(salary|payroll)(\/|$)/.test(path)) ? 'payroll' : adminRouteModules[section]
  return !!module && session.grants.some(grant => grant.module === module && ['view', 'manage'].includes(grant.action)
    && grant.branchId === branchId)
}
export function firstAdminPath(session: AdminSession, branchId = session.branchIds[0] ?? 'all') {
  return Object.keys(adminRouteModules).map(section => `/${section}`)
    .find(path => canViewAdminPath(session, path, branchId)) ?? '/permissions'
}

export async function readAdminSession(): Promise<AdminSession | null> {
  const client = getSupabaseClient()
  const { data: session, error: sessionError } = await client.auth.getSession()
  if (sessionError) throw sessionError
  if (!session.session) return null
  const { data: user, error: userError } = await client.auth.getUser()
  if (userError || !user.user) {
    if (userError && ![401, 403].includes(userError.status ?? 0)) throw userError
    return null
  }
  let { data, error } = await client.rpc('admin_workspace_session')
  if (error?.code === 'PGRST202') {
    const legacy = await client.rpc('admin_session')
    data = legacy.data?.allowed ? { ...legacy.data, superAdmin: true, branchIds: [], grants: [] } : legacy.data
    error = legacy.error
  }
  if (error) throw error
  return data?.allowed === true && typeof data.profile_id === 'string' &&
    user.user.id === session.session.user.id && user.user.email?.toLowerCase() === String(data.email).toLowerCase()
    ? { profileId: data.profile_id, name: data.name, email: data.email,
      superAdmin: data.superAdmin === true, branchIds: Array.isArray(data.branchIds) ? data.branchIds : [],
      grants: Array.isArray(data.grants) ? data.grants : [] } : null
}

export async function signInAdmin(email: string, password: string): Promise<void> {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) throw new Error('Enter your Admin work email.')
  let client: ReturnType<typeof getSupabaseClient>
  try { client = getSupabaseClient() } catch { throw new Error('Admin sign-in is unavailable. Please contact your workspace administrator.') }
  const { error } = await client.auth.signInWithPassword({ email: email.trim().toLowerCase(), password })
  if (error) throw new Error(error.status === 429 ? 'Too many sign-in attempts. Please wait and try again.'
    : !error.status || error.status >= 500 ? 'The sign-in service is unavailable. Please try again.'
    : 'Unable to sign in. Check your Admin email and password.')
  try {
    if (!await readAdminSession()) throw new Error('This account does not have active Admin access.')
  } catch (problem) {
    await client.auth.signOut({ scope: 'local' })
    throw new Error(problem instanceof Error && problem.message === 'This account does not have active Admin access.'
      ? problem.message : 'Unable to verify your Admin access. Please try again.')
  }
}

export async function signOutAdmin(): Promise<void> {
  setDemoSession(null)
  const { error } = await getSupabaseClient().auth.signOut({ scope: 'local' })
  if (error) throw new Error('Unable to complete sign-out. Please try again.')
}
