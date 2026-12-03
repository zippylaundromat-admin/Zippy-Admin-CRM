import { useEffect, useMemo, useState } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useManagement } from '@/features/management/context/ManagementContext'
import { text, number } from '@/features/management/types'
import { dayKey } from '@/utils/date'
import { importLegacyExpenses, newFinanceEntry, seedIncome } from './store'
import type { FinanceContext, FinanceEntry } from './types'
export function useFinanceContext(workspace: 'CRM' | 'Admin', canSubmit: boolean) {
  const admin = useAdmin(), management = useManagement(), [importError, setImportError] = useState('')
  const context = useMemo<FinanceContext>(() => ({ workspace, actor: admin.state.profileName, canSubmit,
    branches: admin.state.branches.map(branch => ({ id: branch.id, name: branch.name, active: branch.status === 'Active' })),
    staff: management.state.records.staff.map(person => ({ id: person.id, name: text(person, 'name'), branchId: text(person, 'branchId'), active: text(person, 'status') === 'Active' })),
    orderCollections: admin.state.payments.filter(payment => payment.purpose === 'Order' && payment.orderId).map(payment => ({ id: payment.id, orderId: payment.orderId, branchId: payment.branchId, customer: admin.state.orders.find(order => order.id === payment.orderId)?.snapshot.customer ?? payment.customerId, amount: payment.amount, method: payment.method, reference: payment.reference, date: payment.createdAt, status: payment.status })),
  }), [workspace, canSubmit, admin.state.profileName, admin.state.branches, admin.state.orders, admin.state.payments, management.state.records.staff])
  useEffect(() => {
    const rows = management.state.records.expenses.filter(row => context.branches.some(branch => branch.id === text(row, 'branchId'))).map((legacy): FinanceEntry => {
      const row = newFinanceEntry('expense', context), branchId = text(legacy, 'branchId'), person = context.staff.find(person => person.branchId === branchId && person.active)
      const status = text(legacy, 'status'), date = text(legacy, 'date') || dayKey(), paid = status === 'Paid', at = `${date}T09:00:00+05:30`
      return { ...row, id: legacy.id, legacyId: legacy.id, branchId, staffId: person?.id ?? '', staffName: person?.name ?? 'Not recorded', title: text(legacy, 'name'), category: text(legacy, 'category'), counterparty: text(legacy, 'vendor'), date, amount: number(legacy, 'amount'), notes: text(legacy, 'description'), amountPaid: paid ? number(legacy, 'amount') : 0, paymentState: paid ? 'Paid' : 'Unpaid', paymentDate: paid ? text(legacy, 'paidAt').slice(0, 10) || date : '', reference: paid ? `LEGACY-${legacy.id}` : '', status: status === 'Draft' ? 'Draft' : status === 'Rejected' ? 'Rejected' : ['Approved', 'Paid'].includes(status) ? 'Approved' : 'Submitted', createdAt: at, submittedAt: status === 'Draft' ? '' : at, version: 1, history: [{ id: `IMPORTED-${legacy.id}`, at, actor: 'Static workspace import', workspace: 'Admin', action: 'Imported', reason: `Existing ${status.toLowerCase()} expense. Staff attribution is a static branch sample.${text(legacy, 'rejectionReason') ? ` Previous rejection: ${text(legacy, 'rejectionReason')}` : ''}`, version: 1 }] }
    })
    const error = importLegacyExpenses(rows) ?? seedIncome(context) ?? ''
    setImportError(error)
  }, [context, management.state.records.expenses])
  return { context, importError, branchId: admin.branchId, notify: admin.notify }
}
