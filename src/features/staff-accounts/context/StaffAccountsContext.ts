import { createContext, useContext } from 'react'
import type { AccountInput, AccountResult, AccountEmail, StaffAccount, AccountRole } from '../types'
export interface StaffAccountsStore {
  accounts: StaffAccount[]; roles: AccountRole[]; loading: boolean; saving: boolean; error: string
  refresh: () => Promise<boolean>
  save: (input: AccountInput, password: string) => Promise<AccountResult>
  deactivate: (id: string) => Promise<string | null>
  resetPassword: (id: string, password: string) => Promise<AccountResult>
  emailFor: (account: StaffAccount) => AccountEmail
}
export const StaffAccountsContext = createContext<StaffAccountsStore | null>(null)
export function useStaffAccounts() {
  const store = useContext(StaffAccountsContext)
  if (!store) throw new Error('StaffAccountsProvider is required')
  return store
}
