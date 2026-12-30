import { setDemoSession } from './demoSession'
import { getSupabaseClient } from '@/lib/supabase/client'
import { readAdminSession } from './adminAuth'
export interface CrmSession {
  profileId: string; name: string; email: string; branchIds: string[]
  grants: { branchId: string; module: string; action: string }[]
}
export async function readCrmSession(): Promise<CrmSession | null> {
  const client = getSupabaseClient()
  const { data: auth, error: authError } = await client.auth.getSession()
  if (authError) throw authError
  if (!auth.session) return null
  const { data, error } = await client.rpc('crm_session')
  if (error) throw error
  return data?.branchIds?.length ? data as CrmSession : null
}
export async function signInWorkspace(email: string, password: string): Promise<'admin' | 'crm'> {
  const client = getSupabaseClient()
  const { error } = await client.auth.signInWithPassword({ email: email.trim().toLowerCase(), password })
  if (error) throw new Error(error.status === 429 ? 'Too many sign-in attempts. Please wait and retry.' : 'Unable to sign in. Check your email and password.')
  try {
    if (await readAdminSession()) { setDemoSession('admin'); return 'admin' }
    if (await readCrmSession()) { setDemoSession('crm'); return 'crm' }
    throw new Error('This account has no active CRM branch assignments.')
  } catch (problem) {
    await client.auth.signOut({ scope: 'local' })
    throw new Error(problem instanceof Error ? problem.message : 'Unable to verify workspace access.')
  }
}
