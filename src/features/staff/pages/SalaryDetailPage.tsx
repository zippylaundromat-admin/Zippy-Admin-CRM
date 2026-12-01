import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useManagement } from '@/features/management/context/ManagementContext'
import { text } from '@/features/management/types'
import { PageHeading, Panel, DetailList, EmptyState, StatusBadge } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { ConfirmAction } from '@/features/management/components/ConfirmAction'
import { money } from '@/utils/date'
export function SalaryDetailPage() {
  const { id } = useParams<'id'>(), management = useManagement(), row = management.state.payroll.find((item) => item.id === id), [pay, setPay] = useState(false)
  if (!row) return <EmptyState as="h1" title="This salary snapshot isn’t here." action={<Link to="/staff">Back to staff</Link>} />
  const person = management.state.records.staff.find((item) => item.id === row.staffId)!
  return <><Link to={`/staff/${row.staffId}`} className="admin-back-link">Staff profile</Link><PageHeading eyebrow={`SALARY SNAPSHOT · ${row.month}`} title={text(person, 'name')} description="Frozen demo calculation, not a statutory payslip." actions={<><StatusBadge status={row.status} />{row.status === 'Draft' && <Button onClick={() => setPay(true)}>Record demo payout</Button>}</>} /><Panel title="Salary breakdown"><DetailList items={[[ 'Reference', row.id ], ['Month', row.month], ['Base salary', money(row.base)], ['Allowances', money(row.allowance)], ['Attendance / unpaid leave deduction', money(row.leaveDeduction)], ['Other deductions', money(row.deduction)], ['Net salary', money(row.net)], ['Paid at', row.paidAt || 'Not recorded'], ['Expense record', row.status === 'Paid' ? <Link to={`/expenses/EX-${row.id}`}>Open linked expense</Link> : 'Created on payout']]} /><p className="admin-callout">Recording a payout creates one linked paid salary expense. Repeating the action cannot create a second payout.</p></Panel>{pay && <ConfirmAction title="Record this salary as paid?" note="This will add a paid expense in the demo. No bank transfer is made." onConfirm={() => management.paySalary(row.id)} onClose={() => setPay(false)} />}</>
}
