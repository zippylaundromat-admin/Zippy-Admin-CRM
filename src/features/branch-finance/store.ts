import { useSyncExternalStore } from 'react'
import { dayKey } from '@/utils/date'
import { readDemoSession } from '@/features/auth/utils/demoSession'
import { validAttachment, attachmentsTotalBytes, sampleReceipt } from './attachments'
import { expenseCategories, incomeCategories, paymentModes, type FinanceContext, type FinanceEntry, type FinanceEvent, type FinanceKind } from './types'
const key = 'zippy.branch-finance.v1'
interface FinanceState { revision: number; entries: FinanceEntry[] }
const listeners = new Set<() => void>()
function load(): FinanceState | undefined {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? 'null') as FinanceState | null
    if (raw && Number.isFinite(raw.revision) && Array.isArray(raw.entries) && raw.entries.every(row => typeof row.id === 'string' && ['expense', 'income'].includes(row.kind) && Array.isArray(row.attachments) && row.attachments.every(validAttachment) && Array.isArray(row.history))) return raw
  } catch { /* Keep this browser session usable when stored data cannot be read. */ }
  return undefined
}
let state: FinanceState = load() ?? { revision: 0, entries: [] }
function sync() { const saved = load(); if (saved && saved.revision > state.revision) { state = saved; listeners.forEach(listener => listener()) } }
if (typeof window !== 'undefined') window.addEventListener('storage', event => { if (event.key === key) sync() })
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
export function useFinanceEntries() { return useSyncExternalStore(subscribe, () => state).entries }
function commit(entries: FinanceEntry[]) {
  const next = { revision: state.revision + 1, entries }
  try { localStorage.setItem(key, JSON.stringify(next)) } catch { return 'Browser storage is full or unavailable. Remove a large attachment and retry; this form has not been discarded.' }
  state = next; listeners.forEach(listener => listener()); return null
}
const validMoney = (value: number) => Number.isFinite(value) && value >= 0 && Math.abs(value * 100 - Math.round(value * 100)) < 0.00001
const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(new Date(`${value}T12:00:00+05:30`).getTime()) && dayKey(new Date(`${value}T12:00:00+05:30`)) === value
const normalize = (value: string) => value.trim().toLowerCase().replace(/\s+/g, '')
function actorAllowed(context: FinanceContext) { return readDemoSession() === (context.workspace === 'Admin' ? 'admin' : 'crm') }
const event = (context: FinanceContext, action: string, reason: string, version: number): FinanceEvent => ({ id: crypto.randomUUID(), at: new Date().toISOString(), actor: context.actor, workspace: context.workspace, action, reason, version })
export function newFinanceEntry(kind: FinanceKind, context: FinanceContext): FinanceEntry {
  const branch = context.branches.find(branch => branch.active), staff = context.staff.find(person => person.active && person.branchId === branch?.id)
  return { id: `FIN-${kind === 'expense' ? 'EX' : 'IN'}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`, kind, branchId: branch?.id ?? '', staffId: staff?.id ?? '', staffName: staff?.name ?? '', title: '', category: kind === 'expense' ? 'Supplies' : 'Other non-order income', date: dayKey(), counterparty: '', phone: '', email: '', documentNumber: '', amount: 0, notes: '', paymentState: 'Unpaid', amountPaid: 0, paymentMode: 'Cash', paymentDate: '', reference: '', bankName: '', accountLast4: '', attachments: [], status: 'Draft', version: 0, createdAt: new Date().toISOString(), submittedAt: '', history: [], legacyId: '', orderId: '', paymentReferences: [] }
}
export function saveFinanceEntry(input: FinanceEntry, submit: boolean, context: FinanceContext): string | null {
  sync()
  const previous = state.entries.find(row => row.id === input.id)
  if (!actorAllowed(context) || !context.canSubmit || !context.branches.some(branch => branch.id === input.branchId && branch.active)) return 'Choose an active branch within your workspace access.'
  if (previous && (previous.kind !== input.kind || !context.branches.some(branch => branch.id === previous.branchId) || !['Draft', 'Rejected'].includes(previous.status) || previous.version !== input.version)) return 'This request has changed or is locked. Close the form and open its latest version.'
  if (input.orderId) return 'Order collections already belong to Payments and cannot be submitted as manual income.'
  const staff = context.staff.find(person => person.id === input.staffId && person.branchId === input.branchId && person.active)
  const row: FinanceEntry = { ...input, title: input.title.trim(), counterparty: input.counterparty.trim(), reference: input.reference.trim(), documentNumber: input.documentNumber.trim(), notes: input.notes.trim(), phone: input.phone.trim(), email: input.email.trim(), bankName: input.bankName.trim(), accountLast4: input.accountLast4.trim(), staffName: staff?.name ?? '', status: submit ? 'Submitted' : 'Draft', version: (previous?.version ?? 0) + 1, createdAt: previous?.createdAt ?? input.createdAt, submittedAt: submit ? new Date().toISOString() : previous?.submittedAt ?? '', history: previous?.history ?? [] }
  if (!validMoney(row.amount) || row.amount < 0 || row.amount > 1000000 || !validMoney(row.amountPaid) || row.amountPaid < 0 || row.amountPaid > row.amount) return 'Enter valid amounts up to INR 10,00,000; the payment cannot exceed the entry.'
  if (!validDate(row.date) || row.date > dayKey()) return 'Choose a valid entry date on or before today.'
  if (row.attachments.length > 4 || row.attachments.some(file => !validAttachment(file)) || row.attachments.reduce((sum, file) => sum + file.size, 0) > attachmentsTotalBytes) return 'Use up to four image/PDF attachments, 2 MB per file and 3 MB in total.'
  if (!(row.kind === 'expense' ? expenseCategories : incomeCategories).includes(row.category) || !paymentModes.includes(row.paymentMode)) return 'Choose a valid category and payment method.'
  if (submit) {
    if (row.title.length < 3 || row.title.length > 120 || row.counterparty.length < 2 || !staff || row.amount <= 0) return 'Enter a title, active branch staff member, payer/payee and positive amount.'
    if (row.phone && !/^(?:\+91[ -]?)?[6-9]\d{9}$/.test(row.phone)) return 'Enter a valid Indian mobile number or leave it blank.'
    if (row.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) return 'Enter a valid email or leave it blank.'
    if (row.accountLast4 && !/^\d{4}$/.test(row.accountLast4)) return 'Account reference must contain only the last four digits.'
    if (row.paymentState === 'Unpaid' && row.amountPaid !== 0 || row.paymentState === 'Paid' && row.amountPaid !== row.amount || row.paymentState === 'Partially paid' && (row.amountPaid <= 0 || row.amountPaid >= row.amount)) return 'Payment status must match the paid/received amount.'
    if (row.amountPaid > 0 && (row.reference.length < 3 || !validDate(row.paymentDate) || row.paymentDate > dayKey() || row.paymentDate < row.date)) return 'Add a payment reference and payment date between the entry date and today.'
  }
  if (row.kind === 'income' && context.orderCollections.some(payment => (row.reference && normalize(payment.reference) === normalize(row.reference)) || [row.title, row.documentNumber, row.reference].some(value => value.toLowerCase().includes(payment.orderId.toLowerCase())))) return 'This reference is already recorded against an order. Use the read-only Order collections tab; do not add it again.'
  if (row.reference && state.entries.some(other => other.id !== row.id && [other.reference, ...(other.paymentReferences ?? [])].some(reference => reference && normalize(reference) === normalize(row.reference)))) return 'This payment reference is already attached to another finance request.'
  if (row.documentNumber && state.entries.some(other => other.id !== row.id && other.kind === row.kind && other.branchId === row.branchId && normalize(other.counterparty) === normalize(row.counterparty) && normalize(other.documentNumber) === normalize(row.documentNumber))) return 'This bill/receipt number already exists for this branch and payer/payee. Edit the original request.'
  if (row.kind === 'income' && submit && state.entries.some(other => other.id !== row.id && other.kind === 'income' && other.status !== 'Rejected' && other.branchId === row.branchId && other.date === row.date && other.amount === row.amount && normalize(other.counterparty) === normalize(row.counterparty) && normalize(other.title) === normalize(row.title))) return 'A matching income entry already exists. Review it before creating another.'
  row.paymentReferences = [...new Set([...(previous?.paymentReferences ?? []), ...(submit && row.reference ? [row.reference] : [])])]
  row.history = [...row.history, event(context, submit ? previous?.status === 'Rejected' ? 'Resubmitted' : 'Submitted' : 'Draft saved', submit ? `${row.kind === 'income' ? 'Non-order income' : 'Expense'} submitted for Admin review. ${row.attachments.length} attachment(s).` : 'Saved without requesting approval.', row.version)]
  return commit(previous ? state.entries.map(other => other.id === row.id ? row : other) : [row, ...state.entries])
}
export function reviewFinanceEntry(id: string, version: number, decision: 'Approved' | 'Rejected', reason: string, context: FinanceContext) {
  sync()
  const row = state.entries.find(row => row.id === id)
  if (!actorAllowed(context) || context.workspace !== 'Admin' || !row || !context.branches.some(branch => branch.id === row.branchId)) return 'Only Admin can review this branch request.'
  if (row.status !== 'Submitted' || row.version !== version) return 'This request was already reviewed or changed. Open its latest details.'
  if (reason.trim().length < 5 || reason.trim().length > 1000) return 'Enter an approval or rejection reason of 5–1,000 characters.'
  if (decision === 'Approved' && row.kind === 'income' && (row.orderId || context.orderCollections.some(payment => [row.reference, ...(row.paymentReferences ?? [])].some(reference => reference && normalize(payment.reference) === normalize(reference))))) return 'This income matches an order collection and cannot be approved twice.'
  const next = { ...row, status: decision, version: row.version + 1, history: [...row.history, event(context, decision, reason.trim(), row.version + 1)] }
  return commit(state.entries.map(other => other.id === id ? next : other))
}
export function recordFinancePayment(id: string, version: number, amount: number, reference: string, date: string, mode: FinanceEntry['paymentMode'], context: FinanceContext) {
  sync()
  const row = state.entries.find(row => row.id === id)
  if (!actorAllowed(context) || context.workspace !== 'Admin' || !row || row.status !== 'Approved' || row.version !== version || !context.branches.some(branch => branch.id === row.branchId)) return 'Only Admin can record payment on the latest approved request.'
  if (!validMoney(amount) || amount <= 0 || amount > Math.round((row.amount - row.amountPaid) * 100) / 100 || reference.trim().length < 3 || reference.trim().length > 100 || !validDate(date) || date < row.date || date > dayKey() || !paymentModes.includes(mode)) return 'Enter a payment within the remaining amount, a reference and a valid date.'
  if (state.entries.some(other => [other.reference, ...(other.paymentReferences ?? [])].some(value => value && normalize(value) === normalize(reference))) || row.kind === 'income' && context.orderCollections.some(payment => normalize(payment.reference) === normalize(reference))) return 'This reference is already recorded. Use a unique payment reference.'
  const paid = Math.round((row.amountPaid + amount) * 100) / 100
  const next: FinanceEntry = { ...row, paymentReferences: [...new Set([...(row.paymentReferences ?? []), ...(row.reference ? [row.reference] : []), reference.trim()])], amountPaid: paid, paymentState: paid === row.amount ? 'Paid' : 'Partially paid', paymentMode: mode, paymentDate: date, reference: reference.trim(), version: row.version + 1, history: [...row.history, event(context, 'Payment recorded', `${mode} · INR ${amount.toFixed(2)} · ${reference.trim()} · ${date}. Static record only.`, row.version + 1)] }
  return commit(state.entries.map(other => other.id === id ? next : other))
}
export function importLegacyExpenses(rows: FinanceEntry[]) {
  sync()
  const ids = new Set(state.entries.map(row => row.id)), additions = rows.filter(row => !ids.has(row.id))
  if (additions.length) return commit([...state.entries, ...additions])
  return null
}
export function seedIncome(context: FinanceContext) {
  const rows: FinanceEntry[] = []
  for (const branch of context.branches) {
    if (!branch.active || state.entries.some(row => row.id === `FIN-IN-SAMPLE-${branch.id}`)) continue
    const staff = context.staff.find(person => person.branchId === branch.id && person.active)
    if (!staff) continue
    const row = newFinanceEntry('income', context)
    Object.assign(row, { id: `FIN-IN-SAMPLE-${branch.id}`, branchId: branch.id, staffId: staff.id, staffName: staff.name, title: 'Recyclable packaging sale', counterparty: 'Local recycling vendor', category: 'Scrap sale', amount: 850, amountPaid: 850, paymentState: 'Paid', paymentMode: 'Cash', paymentDate: dayKey(), reference: `SAMPLE-SCRAP-${branch.id}`, documentNumber: 'SAMPLE-RECEIPT-001', status: 'Submitted', version: 1, submittedAt: row.createdAt, attachments: [sampleReceipt()], paymentReferences: [`SAMPLE-SCRAP-${branch.id}`], history: [event(context, 'Submitted', 'Static non-order income sample awaiting review.', 1)] })
    rows.push(row)
  }
  return importLegacyExpenses(rows)
}
