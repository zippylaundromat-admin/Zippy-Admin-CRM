import type { ReactNode } from 'react'
import { ManagementContext, useManagement, type ManagementStore } from '@/features/management/context/ManagementContext'
import { text } from '@/features/management/types'
import { useCrmAccess } from './CrmAccessContext'
export function CrmManagementGuard({ children }: { children: ReactNode }) {
  const raw = useManagement(), access = useCrmAccess(), branch = (id: string) => access.canBranch(id), staff = raw.state.records.staff.filter(row => branch(text(row, 'branchId'))), staffAllowed = (id: string) => staff.some(row => row.id === id), fail = () => ({ error: 'Your demo role or assigned branches do not allow this action.', id: '' })
  const records = { ...raw.state.records, staff, expenses: raw.state.records.expenses.filter(row => branch(text(row, 'branchId'))), inventory: raw.state.records.inventory.filter(row => branch(text(row, 'branchId'))), offers: raw.state.records.offers.filter(row => text(row, 'branchId') === 'all' || branch(text(row, 'branchId'))) }
  const state = { ...raw.state, records, attendance: raw.state.attendance.filter(row => staffAllowed(row.staffId)), leaves: raw.state.leaves.filter(row => staffAllowed(row.staffId)), payroll: raw.state.payroll.filter(row => branch(row.branchId)), movements: raw.state.movements.filter(row => branch(row.branchId)), redemptions: raw.state.redemptions.filter(row => branch(row.branchId)), statements: raw.state.statements.filter(row => branch(row.branchId)), audit: raw.state.audit.filter(row => branch(row.branchId)) }
  const guarded: ManagementStore = { ...raw, state,
    save: (module, row) => { const current = raw.state.records[module].find(item => item.id === row.id); return ['expenses', 'inventory', 'offers'].includes(module) && access.can(module, 'manage') && branch(text(row, 'branchId')) && (!current || branch(text(current, 'branchId'))) ? raw.save(module, row) : fail() },
    expenseAction: (id, action, reason) => access.can('expenses', 'approve') && records.expenses.some(row => row.id === id) ? raw.expenseAction(id, action, reason) : fail(),
    stock: (id, itemId, kind, quantity, reason) => access.can('inventory', 'manage') && records.inventory.some(row => row.id === itemId) && ['Receive', 'Consume', 'Set counted stock'].includes(kind) ? raw.stock(id, itemId, kind, quantity, reason) : fail(),
    attendance: value => access.can('staff', 'manage') && staffAllowed(value.staffId) ? raw.attendance(value) : fail(),
    leave: value => access.can('staff', 'manage') && staffAllowed(value.staffId) ? raw.leave(value) : fail(),
    decideLeave: (id, status) => access.can('staff', 'approve') && state.leaves.some(row => row.id === id) ? raw.decideLeave(id, status) : fail(),
    useOffer: (id, offerId, branchId, subtotal) => access.can('offers', 'manage') && branch(branchId) && records.offers.some(row => row.id === offerId) ? raw.useOffer(id, offerId, branchId, subtotal) : fail(),
    salary: () => fail(), paySalary: () => fail(), statement: () => fail(), settle: () => fail(), settings: () => fail(),
  }
  return <ManagementContext.Provider value={guarded}>{children}</ManagementContext.Provider>
}
