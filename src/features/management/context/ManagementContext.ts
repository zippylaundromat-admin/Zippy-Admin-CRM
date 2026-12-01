import { createContext, useContext } from 'react'
import type { ManagementState, ModuleKey, RecordRow, Attendance, Leave, Payroll, WorkspaceSettings } from '../types'
export type Result = { error: string | null; id: string }
export interface ManagementStore {
  state: ManagementState
  save: (module: ModuleKey, record: RecordRow) => Result
  expenseAction: (id: string, action: 'Approve' | 'Reject' | 'Pay', reason: string) => Result
  stock: (id: string, itemId: string, kind: string, quantity: number, reason: string) => Result
  attendance: (value: Attendance) => Result
  leave: (value: Leave) => Result
  decideLeave: (id: string, status: 'Approved' | 'Rejected' | 'Cancelled') => Result
  salary: (value: Payroll) => Result
  paySalary: (id: string) => Result
  useOffer: (id: string, offerId: string, branchId: string, subtotal: number) => Result
  statement: (branchId: string, month: string) => Result
  settle: (statementId: string, paymentId: string, amount: number, reference: string) => Result
  settings: (value: WorkspaceSettings) => Result
}
export const ManagementContext = createContext<ManagementStore | null>(null)
export function useManagement() { const value = useContext(ManagementContext); if (!value) throw new Error('ManagementProvider is required'); return value }
