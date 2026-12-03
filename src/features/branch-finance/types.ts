export type FinanceKind = 'expense' | 'income'
export type FinanceStatus = 'Draft' | 'Submitted' | 'Approved' | 'Rejected'
export type PaymentState = 'Unpaid' | 'Partially paid' | 'Paid'
export type FinanceMode = 'Cash' | 'UPI' | 'Card' | 'Bank transfer' | 'Cheque'
export interface FinanceAttachment { id: string; name: string; mime: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf'; size: number; dataUrl: string }
export interface FinanceEvent { id: string; at: string; actor: string; workspace: 'CRM' | 'Admin'; action: string; reason: string; version: number }
export interface FinanceEntry {
  id: string; kind: FinanceKind; branchId: string; staffId: string; staffName: string; title: string; category: string; date: string
  counterparty: string; phone: string; email: string; documentNumber: string; amount: number; notes: string
  paymentState: PaymentState; amountPaid: number; paymentMode: FinanceMode; paymentDate: string; reference: string; bankName: string; accountLast4: string
  attachments: FinanceAttachment[]; status: FinanceStatus; version: number; createdAt: string; submittedAt: string; history: FinanceEvent[]
  legacyId: string; orderId: string; paymentReferences?: string[]
}
export interface FinanceBranch { id: string; name: string; active: boolean }
export interface FinanceStaff { id: string; name: string; branchId: string; active: boolean }
export interface OrderCollection { id: string; orderId: string; branchId: string; customer: string; amount: number; method: string; reference: string; date: string; status: string }
export interface FinanceContext { workspace: 'CRM' | 'Admin'; actor: string; branches: FinanceBranch[]; staff: FinanceStaff[]; orderCollections: OrderCollection[]; canSubmit: boolean }
export const expenseCategories = ['Supplies', 'Utilities', 'Maintenance', 'Transport', 'Rent', 'Salary', 'Staff reimbursement', 'Other']
export const incomeCategories = ['Scrap sale', 'Interest', 'Rental income', 'Supplier reimbursement', 'Other non-order income']
export const paymentModes: FinanceMode[] = ['Cash', 'UPI', 'Card', 'Bank transfer', 'Cheque']
export const statusLabel = (status: FinanceStatus) => status === 'Submitted' ? 'Pending review' : status
export const paymentLabel = (kind: FinanceKind, state: PaymentState) => kind === 'expense' ? state : state === 'Paid' ? 'Received' : state === 'Partially paid' ? 'Partially received' : 'Not received'
