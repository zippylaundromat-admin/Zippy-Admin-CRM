import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useManagement } from '@/features/management/context/ManagementContext'
import { text } from '@/features/management/types'
import { makeId } from '@/utils/date'
import { StaffAccountsContext } from './StaffAccountsContext'
import type { AccountEmail, AccountInput, AccountResult, StaffAccount } from '../types'
export function StaffAccountsProvider({ children }: { children: ReactNode }) {
  const admin = useAdmin(), management = useManagement()
  function seed(): StaffAccount[] {
    return management.state.records.staff.slice(0, 5).map((person, index) => ({ id: `ACC-${101 + index}`, name: text(person, 'name'), email: text(person, 'email'), roleId: text(person, 'roleId'), branchIds: [text(person, 'branchId')], workspace: index === 0 ? 'Admin + CRM' : 'CRM', status: text(person, 'status') === 'Active' ? 'Active' : 'Inactive', createdAt: new Date().toISOString(), credentialUpdatedAt: '' }))
  }
  const [accounts, update] = useState(seed), ref = useRef(accounts)
  useEffect(() => {
    const reset = () => { const next = seed(); ref.current = next; update(next) }
    window.addEventListener('zippy:management-reset', reset)
    return () => window.removeEventListener('zippy:management-reset', reset)
    // Reset restores the same sample accounts without persisting credentials.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const fail = (error: string): AccountResult => ({ error, preview: null })
  const validPassword = (value: string) => value.length >= 8 && value.length <= 72 && /[A-Za-z]/.test(value) && /[0-9]/.test(value) && !/\s/.test(value)
  function emailFor(account: StaffAccount): AccountEmail {
    return { to: account.email, subject: 'Your Zippy workspace account', name: account.name, role: management.state.records.permissions.find(row => row.id === account.roleId)?.['name']?.toString() ?? account.roleId, branches: account.branchIds.map(id => admin.state.branches.find(branch => branch.id === id)?.name ?? id), workspace: account.workspace, password: null, kind: 'Account update' }
  }
  function commit(account: StaffAccount, before: StaffAccount | null, action: string) {
    const next = before ? ref.current.map(row => row.id === account.id ? account : row) : [account, ...ref.current]
    ref.current = next; update(next)
    window.dispatchEvent(new CustomEvent('zippy:admin-audit', { detail: { id: makeId('AU'), at: new Date().toISOString(), actor: admin.state.profileName, module: 'Staff accounts', action, entityId: account.id, branchId: account.branchIds.length === 1 ? account.branchIds[0] : 'all', before: JSON.stringify(before, null, 2), after: JSON.stringify(account, null, 2) } }))
    admin.notify(`${action}. Static demo only.`)
  }
  function save(input: AccountInput, password: string): AccountResult {
    const before = ref.current.find(row => row.id === input.id) ?? null
    const name = input.name.trim(), email = input.email.trim().toLowerCase(), branchIds = [...new Set(input.branchIds)]
    if (name.length < 2 || name.length > 80) return fail('Enter a full name of 2–80 characters.')
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail('Enter a valid work email address.')
    if (ref.current.some(row => row.id !== input.id && row.email.toLowerCase() === email)) return fail('An account already uses this email, including inactive accounts.')
    if (!management.state.records.permissions.some(role => role.id === input.roleId && text(role, 'status') === 'Active')) return fail('Choose an active role from User permissions.')
    if (!branchIds.length || branchIds.some(id => !admin.state.branches.some(branch => branch.id === id && (input.status === 'Inactive' || branch.status === 'Active')))) return fail('Assign at least one valid branch. Active accounts require active branches.')
    if (!['CRM', 'Admin + CRM'].includes(input.workspace) || !['Active', 'Inactive'].includes(input.status)) return fail('Choose a valid workspace and account status.')
    if (!before && !validPassword(password)) return fail('Use 8–72 characters with a letter and number, without spaces. Use a demo password only.')
    const at = new Date().toISOString(), account: StaffAccount = { id: before?.id ?? makeId('ACC'), name, email, roleId: input.roleId, branchIds, workspace: input.workspace, status: input.status, createdAt: before?.createdAt ?? at, credentialUpdatedAt: before?.credentialUpdatedAt ?? at }
    commit(account, before, before ? 'Staff account updated' : 'Staff account created')
    return { error: null, preview: { ...emailFor(account), kind: before ? 'Account update' : 'Invitation', subject: before ? 'Your Zippy account details were updated' : 'You’re invited to your Zippy workspace', password: before ? null : password } }
  }
  function deactivate(id: string) {
    const before = ref.current.find(row => row.id === id)
    if (!before) return 'This account is no longer available.'
    if (before.status === 'Inactive') return 'This account is already inactive.'
    commit({ ...before, status: 'Inactive' }, before, 'Staff account deactivated'); return null
  }
  function resetPassword(id: string, password: string): AccountResult {
    const before = ref.current.find(row => row.id === id)
    if (!before || before.status !== 'Active') return fail('Choose an active account. Reactivate an inactive account through Edit first.')
    if (!validPassword(password)) return fail('Use 8–72 characters with a letter and number, without spaces. Use a demo password only.')
    const account = { ...before, credentialUpdatedAt: new Date().toISOString() }
    commit(account, before, 'Demo account password reset')
    return { error: null, preview: { ...emailFor(account), kind: 'Password reset', subject: 'Your Zippy demo password was reset', password } }
  }
  return <StaffAccountsContext.Provider value={{ accounts, save, deactivate, resetPassword, emailFor }}>{children}</StaffAccountsContext.Provider>
}
