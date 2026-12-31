import { useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { AdminSkeleton, PageHeading, Panel, DetailList, EmptyState, StatusBadge, Field } from '@/components/admin/Primitives'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { dayKey, money } from '@/utils/date'
import { getSupabaseClient } from '@/lib/supabase/client'
import { markSalaryPaid, paise, publishSalary, rupees, useSalaryWorkspace } from '../data/salaryRepository'
import { SalaryEditor } from './SalaryEditor'
import './staff-hub.css'

export function SalaryDetailPage() {
  const { id } = useParams<'id'>()
  const admin = useAdmin()
  const { riders, statements, loading, error, reload } = useSalaryWorkspace()
  const record = statements.find(item => item.id === id)
  const rider = riders.find(item => item.profile_id === record?.staff_id)
  const [editing, setEditing] = useState(false)
  const [payout, setPayout] = useState(false)
  const [method, setMethod] = useState<'cash' | 'online'>('cash')
  const [paymentDate, setPaymentDate] = useState(dayKey())
  const [amount, setAmount] = useState(0)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  const [days, setDays] = useState<{ day_status: string }[]>([])
  const [leaves, setLeaves] = useState<{ pay_treatment: string; requested_days: number; starts_on: string; ends_on: string }[]>([])
  useEffect(() => {
    if (!record) return
    let active = true
    const client = getSupabaseClient()
    void Promise.all([
      client.from('attendance_records').select('day_status').eq('staff_id', record.staff_id).gte('attendance_date', record.period_start).lte('attendance_date', record.period_end),
      client.from('leave_requests').select('pay_treatment,requested_days,starts_on,ends_on').eq('staff_id', record.staff_id).eq('status', 'approved').lte('starts_on', record.period_end).gte('ends_on', record.period_start),
    ]).then(([attendance, leave]) => { if (active) { setDays(attendance.data ?? []); setLeaves(leave.data ?? []) } })
    return () => { active = false }
  }, [record?.id, record?.period_start, record?.period_end, record?.staff_id])
  if (loading) return <div className="staff-workspace staff-salary-detail"><AdminBackButton to="/staff/salary">Back to Salary</AdminBackButton><AdminSkeleton variant="detail" rows={5} /></div>
  if (error || !record || !rider) return <div className="staff-workspace staff-salary-detail"><AdminBackButton to="/staff/salary">Back to Salary</AdminBackButton><EmptyState title={error || 'Salary statement unavailable'} description="" /></div>
  const currentRecord = record
  const gross = record.base_pay_paise + record.incentives_paise + record.attendance_bonus_paise + record.allowance_paise
  const history = statements.filter(item => item.staff_id === rider.profile_id)
  const leaveDays = (treatment: string) => leaves.filter(leave => leave.pay_treatment === treatment).reduce((total, leave) => {
    const start = leave.starts_on > record.period_start ? leave.starts_on : record.period_start
    const end = leave.ends_on < record.period_end ? leave.ends_on : record.period_end
    const overlap = Math.round((Date.parse(`${end}T12:00:00Z`) - Date.parse(`${start}T12:00:00Z`)) / 86400000) + 1
    return total + (leave.starts_on === leave.ends_on ? Number(leave.requested_days) : Math.max(0, overlap))
  }, 0)
  const branch = admin.state.branches.find(item => item.id === record.branch_id)?.name ?? 'Branch'
  async function publish() {
    setBusy(true); setActionError('')
    try { await publishSalary(currentRecord); await reload() }
    catch (cause) { setActionError(cause instanceof Error ? cause.message : 'Unable to publish salary.') }
    finally { setBusy(false) }
  }
  async function submitPayout(event: FormEvent) {
    event.preventDefault(); setBusy(true); setActionError('')
    if (paise(amount) !== currentRecord.net_pay_paise) { setActionError('Payment amount must equal the net salary.'); setBusy(false); return }
    try { await markSalaryPaid(currentRecord, method, paymentDate, paise(amount)); setPayout(false); await reload() }
    catch (cause) { setActionError(cause instanceof Error ? cause.message : 'Unable to mark salary paid.') }
    finally { setBusy(false) }
  }
  return <div className="staff-workspace staff-salary-detail">
    <AdminBackButton to="/staff/salary">Back to Salary</AdminBackButton>
    <PageHeading eyebrow="SALARY" title={rider.name} description={`${branch} · ${record.period_start} – ${record.period_end}`} actions={<>
      {record.status === 'draft' && <><Button variant="secondary" onClick={() => setEditing(true)}>Edit Salary</Button><Button disabled={busy} onClick={() => void publish()}>Publish</Button></>}
      {record.status === 'published' && <Button disabled={busy} onClick={() => { setAmount(rupees(record.net_pay_paise)); setPaymentDate(dayKey()); setActionError(''); setPayout(true) }}>Mark Paid</Button>}
      <StatusBadge status={record.status[0]!.toUpperCase() + record.status.slice(1)} />
    </>} />
    {actionError && <p className="admin-form-error" role="alert">{actionError}</p>}
    <Panel title="Period attendance"><div className="staff-salary-summary">
      <article><small>Present days</small><strong>{days.filter(day => day.day_status === 'present').length}</strong></article>
      <article><small>Half days</small><strong>{days.filter(day => day.day_status === 'half_day').length}</strong></article>
      <article><small>Paid leave</small><strong>{leaveDays('paid')}</strong></article>
      <article><small>Unpaid leave</small><strong>{leaveDays('unpaid')}</strong></article>
    </div></Panel>
    <Panel title="Salary Breakdown"><DetailList items={[
      ['Base Monthly Pay', money(rupees(record.base_pay_paise))],
      ['Delivery Incentives', money(rupees(record.incentives_paise))],
      ['Full Attendance Bonus', money(rupees(record.attendance_bonus_paise))],
      ['Allowances', money(rupees(record.allowance_paise))],
      ['Gross Pay', money(rupees(gross))],
      ['PF / Uniform Deduction', money(rupees(record.pf_deduction_paise))],
      ['Advance Salary EMI Deducted', money(rupees(record.advance_deduction_paise))],
      ['Unpaid Leave Deduction', money(rupees(record.absence_deduction_paise))],
      ['Other Deductions', money(rupees(record.manual_deduction_paise))],
      ['Net Take-Home Pay', money(rupees(record.net_pay_paise))],
      ['Payment date', record.payment_date ?? '—'],
    ]} /></Panel>
    <Panel title="Salary history"><div className="staff-salary-history-scroll"><table className="staff-salary-history-table"><thead><tr><th>Period</th><th>Gross Pay</th><th>Deductions</th><th>Net Take-Home Pay</th><th>Status</th><th>Details</th></tr></thead><tbody>
      {history.map(item => <tr key={item.id}><td>{item.period_start} – {item.period_end}</td><td>{money(rupees(item.base_pay_paise + item.incentives_paise + item.attendance_bonus_paise + item.allowance_paise))}</td><td>{money(rupees(item.pf_deduction_paise + item.advance_deduction_paise + item.absence_deduction_paise + item.manual_deduction_paise))}</td><td>{money(rupees(item.net_pay_paise))}</td><td><StatusBadge status={item.status[0]!.toUpperCase() + item.status.slice(1)} /></td><td><Link className="staff-table-action" to={`/staff/payroll/${item.id}`}>View</Link></td></tr>)}
    </tbody></table></div></Panel>
    {editing && <SalaryEditor initial={record} riders={riders} onSaved={() => { setEditing(false); void reload() }} onClose={() => setEditing(false)} />}
    {payout && <Dialog title="Mark Salary Paid" onClose={() => setPayout(false)}><form className="admin-dialog-body" onSubmit={event => void submitPayout(event)}><Field label="Payment method"><select value={method} onChange={event => setMethod(event.target.value as 'cash' | 'online')}><option value="cash">Cash</option><option value="online">Online</option></select></Field><Field label="Payment date"><input type="date" required max={dayKey()} value={paymentDate} onChange={event => setPaymentDate(event.target.value)} /></Field><Field label="Amount"><input type="number" required min="0.01" step="0.01" value={amount} onChange={event => setAmount(Number(event.target.value))} /></Field>{actionError && <p className="admin-form-error" role="alert">{actionError}</p>}<div className="admin-form-actions"><Button variant="secondary" onClick={() => setPayout(false)}>Cancel</Button><Button disabled={busy} type="submit">Save</Button></div></form></Dialog>}
  </div>
}
