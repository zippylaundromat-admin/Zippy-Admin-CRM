import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { getSupabaseClient } from '@/lib/supabase/client'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { StaffAccountsContext } from './StaffAccountsContext'
import type { AccountEmail, AccountInput, AccountResult, AccountRole, StaffAccount } from '../types'
export function StaffAccountsProvider({ children }: { children: ReactNode }) {
  const admin = useAdmin()
  const [accounts, setAccounts] = useState<StaffAccount[]>([]), [roles, setRoles] = useState<AccountRole[]>([])
  const [loading, setLoading] = useState(true), [saving, setSaving] = useState(false), [error, setError] = useState('')
  const busy = useRef(false)
  const refresh = useCallback(async () => {
    setLoading(true)
    try {
      const { data, error: problem } = await getSupabaseClient().rpc('crm_account_directory')
      if (problem) throw problem
      setAccounts(data.accounts); setRoles(data.roles); setError('')
      return true
    } catch { setError('Unable to load CRM accounts. Check your connection and retry.'); return false }
    finally { setLoading(false) }
  }, [])
  useEffect(() => { const timer = setTimeout(() => void refresh(), 0); return () => clearTimeout(timer) }, [refresh])
  function emailFor(account: StaffAccount): AccountEmail {
    return { to: account.email, subject: 'Your Zippy CRM account', name: account.name,
      role: roles.find(role => role.id === account.roleId)?.name ?? 'CRM account',
      branches: account.branchIds.map(id => admin.state.branches.find(branch => branch.id === id)?.name ?? id), kind: 'Account update' }
  }
  async function mutate(action: string, input: AccountInput, password = ''): Promise<AccountResult> {
    if (busy.current) return { error: 'An account change is already in progress.', preview: null }
    busy.current = true; setSaving(true)
    try {
      const { data, error: problem } = await getSupabaseClient().functions.invoke('crm-accounts', { body: { action, input, password } })
      if (problem || data?.error) throw new Error(data?.error || 'Unable to save the CRM account. Check the details and retry.')
      await refresh()
      window.dispatchEvent(new Event('zippy:crm-accounts-changed'))
      admin.notify(action === 'reset' ? 'Password updated.' : 'CRM account saved.')
      return { error: null, preview: { ...emailFor({ ...input, createdAt: '', credentialUpdatedAt: '' }),
        kind: action === 'reset' ? 'Password reset' : input.id ? 'Account update' : 'Invitation' } }
    } catch (problem) { return { error: problem instanceof Error ? problem.message : 'Unable to save the CRM account.', preview: null } }
    finally { busy.current = false; setSaving(false) }
  }
  async function deactivate(id: string) {
    const account = accounts.find(row => row.id === id)
    if (!account) return 'This account is no longer available.'
    return (await mutate('save', { ...account, status: 'Inactive' })).error
  }
  return <StaffAccountsContext.Provider value={{ accounts, roles, loading, saving, error, refresh,
    save: (input, password) => mutate('save', input, password), deactivate,
    resetPassword: async (id, password) => { const account = accounts.find(row => row.id === id); return account ? mutate('reset', account, password) : { error: 'Account unavailable.', preview: null } }, emailFor }}>{children}</StaffAccountsContext.Provider>
}
