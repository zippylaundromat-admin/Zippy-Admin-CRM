export type ModuleKey = 'staff' | 'inventory' | 'expenses' | 'offers' | 'permissions'
export interface RecordRow { id: string; [key: string]: string | number | boolean }
export const text = (row: RecordRow, key: string) => String(row[key] ?? '')
export const number = (row: RecordRow, key: string) => Number(row[key] ?? 0)
export interface FieldSpec { key: string; label: string; type?: 'text' | 'number' | 'date' | 'email' | 'tel' | 'select' | 'textarea'; options?: string[]; required?: boolean; min?: number; max?: number; step?: number; immutable?: boolean }
export interface ModuleDefinition { key: ModuleKey; title: string; eyebrow: string; description: string; singular: string; fields: FieldSpec[]; defaults: Omit<RecordRow, 'id'> }
export interface Attendance { id: string; staffId: string; date: string; status: 'Present' | 'Absent' | 'Half day' | 'Leave'; clockIn: string; clockOut: string }
export interface Leave { id: string; staffId: string; from: string; to: string; type: 'Paid' | 'Unpaid'; reason: string; status: 'Pending' | 'Approved' | 'Rejected' | 'Cancelled' }
export interface Payroll { id: string; staffId: string; branchId: string; month: string; base: number; allowance: number; deduction: number; leaveDeduction: number; net: number; status: 'Draft' | 'Paid'; paidAt: string }
export interface Movement { id: string; itemId: string; branchId: string; delta: number; balance: number; reason: string; at: string }
export interface Redemption { id: string; offerId: string; branchId: string; subtotal: number; discount: number; at: string }
export interface Statement { id: string; branchId: string; month: string; base: number; rate: number; amount: number; paid: number; generatedAt: string; payments: { id: string; amount: number; reference: string; at: string }[] }
export interface AuditEntry { id: string; at: string; actor: string; module: string; action: string; entityId: string; branchId: string; before: string; after: string }
export interface WorkspaceSettings { businessName: string; email: string; phone: string; address: string; documentNote: string; density: 'Comfortable' | 'Compact'; lowStockAlerts: boolean; dailySummary: boolean; emailAlerts: boolean }
export interface ManagementState { records: Record<ModuleKey, RecordRow[]>; attendance: Attendance[]; leaves: Leave[]; payroll: Payroll[]; movements: Movement[]; redemptions: Redemption[]; statements: Statement[]; audit: AuditEntry[]; settings: WorkspaceSettings }
