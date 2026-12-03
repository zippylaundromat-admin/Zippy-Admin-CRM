import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { dayKey, makeId, shiftDay } from '@/utils/date'
import { roundMoney } from '@/features/orders/utils/orderPricing'
import { ManagementContext } from './ManagementContext'
import { seedManagement } from '../data/seedManagement'
import type { ManagementState, ModuleKey, RecordRow, AuditEntry, Attendance, Leave, Payroll, WorkspaceSettings } from '../types'
import { number, text } from '../types'
import { leaveDeduction, offerDiscount, policyModules, royaltyBase } from '../rules'
export function ManagementProvider({ children, cleanLabels = false }: { children: ReactNode; cleanLabels?: boolean }) {
  function initialState(): ManagementState {
    const seed = seedManagement()
    if (!cleanLabels) return seed
    return { ...seed, settings: { ...seed.settings, email: seed.settings.email.replace(/\.demo$/i, '.example') }, records: { ...seed.records, staff: seed.records.staff.map(row => ({ ...row, email: text(row, 'email').replace(/\.demo$/i, '.example') })) } }
  }
  const admin = useAdmin(), [state, update] = useState(initialState), ref = useRef(state)
  const fail = (error: string) => ({ error, id: '' })
  function commit(next: ManagementState, module: string, action: string, id: string, before: unknown, after: unknown, branchId = 'all') {
    const entry: AuditEntry = { id: makeId('AU'), at: new Date().toISOString(), actor: admin.state.profileName, module, action, entityId: id, branchId, before: JSON.stringify(before, null, 2), after: JSON.stringify(after, null, 2) }
    const value = { ...next, audit: [entry, ...ref.current.audit] }
    ref.current = value; update(value); admin.notify(`${action}. Demo changes only.`)
    return { error: null, id }
  }
  useEffect(() => {
    const receive = (event: Event) => { const entry = (event as CustomEvent<AuditEntry>).detail; if (!entry?.id) return; const next = { ...ref.current, audit: [entry, ...ref.current.audit] }; ref.current = next; update(next) }
    const reset = () => { const next = initialState(); ref.current = next; update(next) }
    window.addEventListener('zippy:admin-audit', receive); window.addEventListener('zippy:management-reset', reset)
    return () => { window.removeEventListener('zippy:admin-audit', receive); window.removeEventListener('zippy:management-reset', reset) }
  }, [])
  function save(module: ModuleKey, input: RecordRow) {
    const current = ref.current, existing = current.records[module].find((row) => row.id === input.id), value = { ...input }
    for (const key of Object.keys(value)) if (typeof value[key] === 'string') value[key] = String(value[key]).trim()
    if (text(value, 'name').length < 2) return fail('Enter a name of at least two characters.')
    if (module !== 'permissions' && text(value, 'branchId') !== 'all' && !admin.state.branches.some((branch) => branch.id === text(value, 'branchId'))) return fail('Choose a valid branch.')
    if (module === 'staff') {
      if (!/^[6-9]\d{9}$/.test(text(value, 'phone')) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text(value, 'email'))) return fail('Enter a valid mobile number and email.')
      if (current.records.staff.some((row) => row.id !== value.id && (text(row, 'email').toLowerCase() === text(value, 'email').toLowerCase() || text(row, 'phone') === text(value, 'phone')))) return fail('This email or mobile is already assigned to a staff member.')
      if (!current.records.permissions.some((role) => role.id === text(value, 'roleId') && text(role, 'status') === 'Active')) return fail('Choose an active role.')
      if (!Number.isFinite(number(value, 'salary')) || number(value, 'salary') <= 0 || number(value, 'salary') > 1000000) return fail('Enter a valid monthly salary up to ₹10,00,000.')
    }
    if (module === 'inventory') {
      if (existing && (text(value, 'unit') !== text(existing, 'unit') || text(value, 'branchId') !== text(existing, 'branchId'))) return fail('An inventory account’s unit and branch cannot change after opening.')
      if (existing) value['stock'] = number(existing, 'stock')
      if (!['stock', 'reorder', 'cost'].every((key) => Number.isFinite(number(value, key)) && number(value, key) >= 0 && number(value, key) <= 1000000)) return fail('Stock, reorder level and cost must be valid non-negative numbers.')
      if (text(value, 'unit') === 'piece' && (!Number.isInteger(number(value, 'stock')) || !Number.isInteger(number(value, 'reorder')))) return fail('Piece counts and reorder levels must be whole numbers.')
    }
    if (module === 'inventory' || module === 'offers') {
      value['code'] = text(value, 'code').toUpperCase()
      if (!/^[A-Z0-9-]{3,24}$/.test(text(value, 'code')) || current.records[module].some((row) => row.id !== value.id && text(row, 'code').toUpperCase() === text(value, 'code'))) return fail('Use a unique 3–24 character code with letters, numbers or hyphens.')
    }
    if (module === 'expenses') {
      if (existing && !['Draft', 'Rejected'].includes(text(existing, 'status'))) return fail('Submitted or paid expense records are locked; use the approval workflow.')
      if (!Number.isFinite(number(value, 'amount')) || number(value, 'amount') <= 0 || number(value, 'amount') > 1000000 || text(value, 'date') > dayKey()) return fail('Enter a valid expense amount and a date no later than today.')
      value['status'] = text(value, 'status') === 'Draft' ? 'Draft' : 'Pending'; value['paidAt'] = ''; value['linkedPayroll'] = ''; value['rejectionReason'] = ''
    }
    if (module === 'offers') {
      value['used'] = existing ? number(existing, 'used') : 0
      if (text(value, 'ends') < text(value, 'starts') || !text(value, 'starts') || !text(value, 'ends')) return fail('The offer end date must be on or after its start date.')
      if (!['value', 'minimum', 'cap', 'limit'].every((key) => Number.isFinite(number(value, key)) && number(value, key) >= 0) || number(value, 'value') <= 0 || number(value, 'cap') <= 0 || !Number.isInteger(number(value, 'limit')) || number(value, 'limit') < Math.max(1, number(value, 'used')) || (text(value, 'kind') === 'Percentage' && number(value, 'value') > 100)) return fail('Check the discount, cap, minimum and whole-number usage limit.')
    }
    if (module === 'permissions') {
      if (existing?.['protected']) return fail('The built-in Super Admin policy is protected.')
      if (current.records.permissions.some((role) => role.id !== value.id && text(role, 'name').toLowerCase() === text(value, 'name').toLowerCase())) return fail('A role already uses that name.')
      value['protected'] = false
      const allowed = policyModules.flatMap((key) => [`${key}:view`, `${key}:manage`])
      if (text(value, 'grants').split(',').filter(Boolean).some((grant) => !allowed.includes(grant))) return fail('Choose valid permissions from the matrix.')
    }
    const records = { ...current.records, [module]: existing ? current.records[module].map((row) => row.id === value.id ? value : row) : [value, ...current.records[module]] }
    const movements = module === 'inventory' && !existing ? [...current.movements, { id: makeId('MV'), itemId: value.id, branchId: text(value, 'branchId'), delta: number(value, 'stock'), balance: number(value, 'stock'), reason: 'Opening stock.', at: new Date().toISOString() }] : current.movements
    return commit({ ...current, records, movements }, module, existing ? 'Record updated' : 'Record added', value.id, existing ?? null, value, text(value, 'branchId') || 'all')
  }
  function expenseAction(id: string, action: 'Approve' | 'Reject' | 'Pay', reason: string) {
    const current = ref.current, row = current.records.expenses.find((item) => item.id === id)
    if (!row || (action === 'Pay' ? text(row, 'status') !== 'Approved' : text(row, 'status') !== 'Pending')) return fail('This expense is not eligible for that transition.')
    if (action === 'Reject' && reason.trim().length < 3) return fail('Add a rejection reason.')
    const next = { ...row, status: action === 'Pay' ? 'Paid' : action === 'Approve' ? 'Approved' : 'Rejected', paidAt: action === 'Pay' ? new Date().toISOString() : '', rejectionReason: action === 'Reject' ? reason.trim() : '' }
    return commit({ ...current, records: { ...current.records, expenses: current.records.expenses.map((item) => item.id === id ? next : item) } }, 'expenses', `Expense ${next.status.toLowerCase()}`, id, row, next, text(row, 'branchId'))
  }
  function stock(id: string, itemId: string, kind: string, quantity: number, reason: string) {
    const current = ref.current, item = current.records.inventory.find((row) => row.id === itemId)
    if (current.movements.some((row) => row.id === id)) return { error: null, id }
    if (!item || !Number.isFinite(quantity) || quantity < 0 || quantity > 1000000 || reason.trim().length < 3 || (text(item, 'unit') === 'piece' && !Number.isInteger(quantity))) return fail('Enter a valid quantity and reason; pieces use whole numbers.')
    const delta = roundMoney(kind === 'Receive' ? quantity : kind === 'Consume' ? -quantity : quantity - number(item, 'stock')), balance = roundMoney(number(item, 'stock') + delta)
    if (balance < 0 || delta === 0) return fail('This movement would overdraw stock or make no change.')
    const movement = { id, itemId, branchId: text(item, 'branchId'), delta, balance, reason: reason.trim(), at: new Date().toISOString() }
    return commit({ ...current, movements: [...current.movements, movement], records: { ...current.records, inventory: current.records.inventory.map((row) => row.id === itemId ? { ...row, stock: balance } : row) } }, 'inventory', 'Stock movement recorded', id, item, movement, movement.branchId)
  }
  function attendance(value: Attendance) {
    const current = ref.current, person = current.records.staff.find((row) => row.id === value.staffId && text(row, 'status') === 'Active')
    if (!person || value.date > dayKey()) return fail('Choose active staff and a date no later than today.')
    if (['Present', 'Half day'].includes(value.status) && (!value.clockIn || !value.clockOut || value.clockOut <= value.clockIn)) return fail('Enter a same-day clock-out time after clock-in.')
    if (current.leaves.some((leave) => leave.staffId === value.staffId && leave.status === 'Approved' && leave.from <= value.date && leave.to >= value.date) && value.status !== 'Leave') return fail('Approved leave covers this date. Cancel that leave before recording attendance.')
    const existing = current.attendance.find((row) => row.staffId === value.staffId && row.date === value.date)
    const row = { ...value, id: existing?.id ?? value.id, clockIn: ['Present', 'Half day'].includes(value.status) ? value.clockIn : '', clockOut: ['Present', 'Half day'].includes(value.status) ? value.clockOut : '' }
    return commit({ ...current, attendance: existing ? current.attendance.map((item) => item.id === existing.id ? row : item) : [row, ...current.attendance] }, 'staff', 'Attendance recorded', row.id, existing ?? null, row, text(person, 'branchId'))
  }
  function leave(value: Leave) {
    const current = ref.current, person = current.records.staff.find((row) => row.id === value.staffId && text(row, 'status') === 'Active')
    if (!person || !value.from || !value.to || value.to < value.from || value.to > shiftDay(value.from, 30) || value.reason.trim().length < 3) return fail('Choose active staff, a reason, and a valid range of up to 31 days.')
    if (current.leaves.some((row) => row.staffId === value.staffId && ['Pending', 'Approved'].includes(row.status) && row.from <= value.to && row.to >= value.from)) return fail('An active leave request overlaps these dates.')
    const row = { ...value, status: 'Pending' as const, reason: value.reason.trim() }
    return commit({ ...current, leaves: [row, ...current.leaves] }, 'staff', 'Leave requested', row.id, null, row, text(person, 'branchId'))
  }
  function decideLeave(id: string, status: 'Approved' | 'Rejected' | 'Cancelled') {
    const current = ref.current, leave = current.leaves.find((row) => row.id === id)
    if (!leave || (status === 'Cancelled' ? !['Approved', 'Pending'].includes(leave.status) : leave.status !== 'Pending')) return fail('This request is no longer eligible for that decision.')
    if (status === 'Approved' && current.attendance.some((row) => row.staffId === leave.staffId && row.date >= leave.from && row.date <= leave.to && ['Present', 'Half day'].includes(row.status))) return fail('Present attendance is already recorded in this range. Review it before approving leave.')
    const next = { ...leave, status }
    return commit({ ...current, leaves: current.leaves.map((row) => row.id === id ? next : row) }, 'staff', `Leave ${status.toLowerCase()}`, id, leave, next, text(current.records.staff.find((row) => row.id === leave.staffId)!, 'branchId'))
  }
  function salary(input: Payroll) {
    const current = ref.current, person = current.records.staff.find((row) => row.id === input.staffId && text(row, 'status') === 'Active')
    if (!person || !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.month) || current.payroll.some((row) => row.staffId === input.staffId && row.month === input.month)) return fail('Choose active staff and a valid month without an existing salary draft.')
    const base = number(person, 'salary'), absence = leaveDeduction(current, person.id, input.month, base), net = roundMoney(base + input.allowance - input.deduction - absence)
    if (![input.allowance, input.deduction, net].every((value) => Number.isFinite(value) && value >= 0 && value <= 1000000)) return fail('Allowances/deductions must be valid and cannot make net pay negative.')
    const row: Payroll = { ...input, base, branchId: text(person, 'branchId'), leaveDeduction: absence, net, status: 'Draft', paidAt: '' }
    return commit({ ...current, payroll: [row, ...current.payroll] }, 'staff', 'Salary draft created', row.id, null, row, row.branchId)
  }
  function paySalary(id: string) {
    const current = ref.current, row = current.payroll.find((item) => item.id === id)
    if (!row || row.status !== 'Draft') return fail('This salary is already paid or unavailable.')
    const next = { ...row, status: 'Paid' as const, paidAt: new Date().toISOString() }, expense: RecordRow = { id: `EX-${id}`, name: `Salary · ${row.month}`, branchId: row.branchId, category: 'Salary', amount: row.net, date: dayKey(), vendor: text(current.records.staff.find((person) => person.id === row.staffId)!, 'name'), description: `Linked salary ${id}.`, status: 'Paid', paidAt: next.paidAt, linkedPayroll: id, rejectionReason: '' }
    return commit({ ...current, payroll: current.payroll.map((item) => item.id === id ? next : item), records: { ...current.records, expenses: [expense, ...current.records.expenses] } }, 'staff', 'Demo salary paid', id, row, next, row.branchId)
  }
  return <ManagementContext.Provider value={{ state, save, expenseAction, stock, attendance, leave, decideLeave, salary, paySalary,
    useOffer: (id, offerId, branchId, subtotal) => { const current = ref.current, row = current.records.offers.find((item) => item.id === offerId); if (current.redemptions.some((item) => item.id === id)) return { error: null, id }; if (!row) return fail('Offer unavailable.'); const result = offerDiscount(row, subtotal, branchId); if (result.error) return fail(result.error); const redemption = { id, offerId, branchId, subtotal, discount: result.discount, at: new Date().toISOString() }; return commit({ ...current, redemptions: [redemption, ...current.redemptions], records: { ...current.records, offers: current.records.offers.map((item) => item.id === offerId ? { ...item, used: number(item, 'used') + 1 } : item) } }, 'offers', 'Offer use simulated', id, row, redemption, branchId) },
    statement: (branchId, month) => { const current = ref.current, branch = admin.state.branches.find((row) => row.id === branchId && row.ownership === 'Franchise'); const existing = current.statements.find((row) => row.branchId === branchId && row.month === month); if (existing) return { error: null, id: existing.id }; if (!branch || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return fail('Choose a franchise branch and valid month.'); const base = royaltyBase(admin.state, branchId, month), row = { id: makeId('RS'), branchId, month, base, rate: branch.royalty, amount: roundMoney(base * branch.royalty / 100), paid: 0, generatedAt: new Date().toISOString(), payments: [] }; return commit({ ...current, statements: [row, ...current.statements] }, 'franchise', 'Royalty statement generated', row.id, null, row, branchId) },
    settle: (statementId, paymentId, amount, reference) => { const current = ref.current, row = current.statements.find((item) => item.id === statementId); if (row?.payments.some((payment) => payment.id === paymentId)) return { error: null, id: statementId }; if (!row || !Number.isFinite(amount) || amount <= 0 || Math.round(amount * 100) > Math.round((row.amount - row.paid) * 100) || reference.trim().length < 3) return fail('Enter an amount within the remaining royalty due and a reference.'); const next = { ...row, paid: roundMoney(row.paid + amount), payments: [...row.payments, { id: paymentId, amount: roundMoney(amount), reference: reference.trim(), at: new Date().toISOString() }] }; return commit({ ...current, statements: current.statements.map((item) => item.id === row.id ? next : item) }, 'franchise', 'Royalty receipt recorded', row.id, row, next, row.branchId) },
    settings: (value: WorkspaceSettings) => { if (value.businessName.trim().length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email) || !/^[6-9]\d{9}$/.test(value.phone)) return fail('Enter a business name, valid email and 10-digit mobile.'); return commit({ ...ref.current, settings: { ...value, businessName: value.businessName.trim(), address: value.address.trim(), documentNote: value.documentNote.trim() } }, 'settings', 'Workspace preferences saved', 'settings', ref.current.settings, value) },
  }}>{children}</ManagementContext.Provider>
}
