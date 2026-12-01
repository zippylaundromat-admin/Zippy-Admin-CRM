import { createContext, useContext } from 'react'
import type { AccountInput, AccountResult, AccountEmail, StaffAccount } from '../types'
export interface StaffAccountsStore {
  accounts: StaffAccount[]
  save: (input: AccountInput, password: string) => AccountResult
  deactivate: (id: string) => string | null
  resetPassword: (id: string, password: string) => AccountResult
  emailFor: (account: StaffAccount) => AccountEmail
}
export const StaffAccountsContext = createContext<StaffAccountsStore | null>(null)
export function useStaffAccounts() {
  const store = useContext(StaffAccountsContext)
  if (!store) throw new Error('StaffAccountsProvider is required')
  return store
}
