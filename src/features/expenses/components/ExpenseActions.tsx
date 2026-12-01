import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useManagement } from '@/features/management/context/ManagementContext'
import type { RecordRow } from '@/features/management/types'
import { text } from '@/features/management/types'
import { Panel, DetailList } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { ConfirmAction } from '@/features/management/components/ConfirmAction'
export function ExpenseActions({ row }: { row: RecordRow }) {
  const management = useManagement(), [action, setAction] = useState<'Approve' | 'Reject' | 'Pay' | null>(null)
  return <Panel title="Review & payment trail"><DetailList items={[[ 'Paid at', text(row, 'paidAt') || 'Not recorded' ], ['Review note', text(row, 'rejectionReason') || 'No rejection note'], ['Linked salary', text(row, 'linkedPayroll') ? <Link to={`/staff/payroll/${text(row, 'linkedPayroll')}`}>{text(row, 'linkedPayroll')}</Link> : 'Not a salary payout']]} /><div className="ops-inline-actions">{text(row, 'status') === 'Pending' && <><Button variant="secondary" onClick={() => setAction('Reject')}>Reject request</Button><Button onClick={() => setAction('Approve')}>Approve expense</Button></>}{text(row, 'status') === 'Approved' && <Button onClick={() => setAction('Pay')}>Record demo payout</Button>}</div><p className="admin-callout">Draft or rejected expenses can be edited and resubmitted. Approved/paid records are locked. No real disbursement is made.</p>{action && <ConfirmAction title={`${action} this expense?`} note="This updates the demo expense workflow and audit log only." reasonRequired={action === 'Reject'} onConfirm={(reason) => management.expenseAction(row.id, action, reason)} onClose={() => setAction(null)} />}</Panel>
}
