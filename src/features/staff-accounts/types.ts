export interface StaffAccount {
  id: string; name: string; email: string; roleId: string; branchIds: string[]
  workspace: 'CRM'; status: 'Active' | 'Inactive'; createdAt: string; credentialUpdatedAt: string
}
export interface AccountRole { id: string; name: string; code: string }
export type AccountInput = Pick<StaffAccount, 'id' | 'name' | 'email' | 'roleId' | 'branchIds' | 'workspace' | 'status'>
export interface AccountEmail {
  to: string; subject: string; name: string; role: string; branches: string[]
  kind: 'Invitation' | 'Password reset' | 'Account update'
}
export type AccountResult = { error: string | null; preview: AccountEmail | null }
