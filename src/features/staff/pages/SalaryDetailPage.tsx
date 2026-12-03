import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useManagement } from '@/features/management/context/ManagementContext'
import { text } from '@/features/management/types'
import { PageHeading, Panel, DetailList, EmptyState, StatusBadge, Field } from '@/components/admin/Primitives'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { money } from '@/utils/date'
import { saveOperations, useOperations } from '@/features/admin/operations/store'
import { payrollDefaults } from '@/features/admin/operations/WorkforceDetails'

export function SalaryDetailPage() {
  const { id } = useParams<'id'>(), management = useManagement(), row = management.state.payroll.find(item => item.id === id), [pay, setPay] = useState(false)
  const components = useOperations(`salary:${id}`, payrollDefaults), payout = useOperations(`salary-payout:${id}`, {})
  const [reference, setReference] = useState(''), [error, setError] = useState('')
  if (!row) return <EmptyState as="h1" title="This salary snapshot isn’t here." action={<AdminBackButton to="/staff">Back to staff</AdminBackButton>} />
  const person = management.state.records.staff.find(item => item.id === row.staffId)!
  const incentives = Number(components['incentives']), attendanceBonus = Number(components['attendanceBonus']), pf = Number(components['pf']), advanceEmi = Number(components['advanceEmi'])
  function submit(event: FormEvent) {
    event.preventDefault()
    if (!row || reference.trim().length < 3) { setError('Enter a payout reference of at least three characters.'); return }
    const result = management.paySalary(row.id)
    if (result.error) { setError(result.error); return }
    saveOperations(`salary-payout:${row.id}`, { reference: reference.trim() }); setPay(false)
  }
  return <><AdminBackButton to={`/staff/${row.staffId}`}>Staff profile</AdminBackButton><PageHeading eyebrow={`SALARY SNAPSHOT · ${row.month}`} title={text(person, 'name')} description="Frozen salary calculation" actions={<><StatusBadge status={row.status} />{row.status === 'Draft' && <Button onClick={() => setPay(true)}>Record payout</Button>}</>} />
    <Panel title="Salary breakdown"><DetailList items={[
      ['Reference', row.id], ['Month', row.month], ['Base salary', money(row.base)], ['Other allowances', money(row.allowance - incentives - attendanceBonus)], ['Order incentives', money(incentives)], ['Attendance bonus', money(attendanceBonus)], ['Delivered orders', Number(components['deliveredOrders'])], ['Attendance / unpaid leave deduction', money(row.leaveDeduction)], ['PF deduction', money(pf)], ['Advance instalment', money(advanceEmi)], ['Other deductions', money(row.deduction - pf - advanceEmi)], ['Net salary', money(row.net)], ['Paid at', row.paidAt || 'Not recorded'], ['Payout reference', String(payout['reference'] ?? 'Not recorded')], ['Expense record', row.status === 'Paid' ? <Link key="expense" to={`/expenses/EX-${row.id}`}>Open linked expense</Link> : 'Created on payout'],
    ]} /></Panel>
    {pay && <Dialog title="Record salary payout" onClose={() => setPay(false)} className="admin-dialog"><form className="admin-dialog-body" onSubmit={submit}><p>{money(row.net)} · {text(person, 'name')}</p><Field label="Bank / payout reference"><input autoFocus required minLength={3} maxLength={100} value={reference} onChange={event => setReference(event.target.value)} /></Field><p className="aop-note">Records one linked salary expense. No bank transfer is made.</p>{error && <p role="alert" className="admin-form-error">{error}</p>}<div className="admin-form-actions"><Button variant="secondary" onClick={() => setPay(false)}>Cancel</Button><Button type="submit">Record payout</Button></div></form></Dialog>}
  </>
}
