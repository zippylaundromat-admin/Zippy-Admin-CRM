import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/admin/AdminDialog'
import { AdminSkeleton, Field, Panel, StatusBadge } from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { registerAdminRefresh } from '@/features/admin/context/adminRefreshRegistry'
import { readLeaveDirectoryRiders } from '../data/leavePolicyRepository'
import { leaveDaysExcludingHolidays } from '../data/leaveDays'
import type { SalaryRider } from '../data/salaryRepository'
import {
  readAdminLeaveWorkspace, reviewAdminLeave, subscribeAdminLeave,
  type AdminCompanyHoliday, type AdminLeaveEntitlement, type AdminLeaveRequest, type AdminLeaveWorkspace,
} from '../data/leaveRepository'
import { displayDate } from '@/utils/date'
import { getSupabaseClient } from '@/lib/supabase/client'
import './admin-leave-management.css'

const empty: AdminLeaveWorkspace = { requests: [], entitlements: [], holidays: [] }
const titleCase = (value: string) => value.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase())
const leaveTypes = ['casual', 'sick', 'paid_off']

export function AdminLeaveManagement() {
  const admin = useAdmin()
  const [riderRows, setRiderRows] = useState<SalaryRider[]>([])
  const [riderLoading, setRiderLoading] = useState(true)
  const [riderError, setRiderError] = useState('')
  const [workspace, setWorkspace] = useState(empty)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [selected, setSelected] = useState<{ row: AdminLeaveRequest; action: 'approve' | 'reject' | 'cancel' } | null>(null)
  const [reason, setReason] = useState('')
  const [decisionPay, setDecisionPay] = useState<'paid' | 'unpaid'>('paid')
  const [busy, setBusy] = useState(false)
  const [createOpen, setCreateOpen] = useState(false)

  const reload = useCallback(async () => {
    try {
      setWorkspace(await readAdminLeaveWorkspace(admin.branchId))
      setError('')
      return true
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Leave data could not be loaded.')
      return false
    } finally { setLoading(false) }
  }, [admin.branchId])
  useEffect(() => {
    setLoading(true)
    const unregister = registerAdminRefresh(reload)
    void reload()
    const unsubscribe = subscribeAdminLeave(() => { void reload() })
    const onFocus = () => { void reload() }
    window.addEventListener('focus', onFocus)
    return () => { unregister(); unsubscribe(); window.removeEventListener('focus', onFocus) }
  }, [reload])

  useEffect(() => {
    let active = true
    setRiderLoading(true)
    void readLeaveDirectoryRiders().then(rows => {
      if (active) { setRiderRows(rows); setRiderError('') }
    }).catch(cause => {
      if (active) setRiderError(cause instanceof Error ? cause.message : 'Rider names could not be loaded.')
    }).finally(() => { if (active) setRiderLoading(false) })
    return () => { active = false }
  }, [admin.branchId])

  const branchNames = new Map(admin.state.branches.map(branch => [branch.id, branch.name]))
  const staff = riderRows.filter(row => row.status === 'Active' && (admin.branchId === 'all' || row.branch_id === admin.branchId))
  const people = new Map(riderRows.map(row => [row.profile_id, row.name]))
  const name = (id: string) => people.get(id) ?? 'Rider'
  const upcomingHolidays = workspace.holidays.filter(row => row.holiday_date >= new Date().toISOString().slice(0, 10))
  const leaveColumns: Column<AdminLeaveRequest>[] = [
    { key: 'person', label: 'Staff', render: row => <><strong>{name(row.staff_id)}</strong><small>{branchNames.get(row.branch_id) ?? 'Branch'}</small></> },
    { key: 'leave', label: 'Leave', render: row => `${titleCase(row.leave_type)} · ${row.pay_treatment}` },
    { key: 'dates', label: 'Dates', render: row => `${displayDate(row.starts_on)} – ${displayDate(row.ends_on)} · ${leaveDaysExcludingHolidays(row.starts_on, row.ends_on, row.requested_days, row.branch_id, workspace.holidays)} day(s)` },
    { key: 'reason', label: 'Reason', render: row => <span title={row.reason}>{row.reason}</span> },
    { key: 'status', label: 'Status', render: row => <StatusBadge status={titleCase(row.status)} /> },
    { key: 'decision', label: 'Decision', render: row => <div className="admin-row-actions">
      {row.status === 'pending' && <><button type="button" className="admin-text-button" onClick={() => { setSelected({ row, action: 'approve' }); setDecisionPay(row.pay_treatment); setReason('') }}>Approve</button><button type="button" className="admin-text-button" onClick={() => { setSelected({ row, action: 'reject' }); setReason('') }}>Reject</button></>}
      {['pending', 'approved'].includes(row.status) && <button type="button" className="admin-text-button" onClick={() => { setSelected({ row, action: 'cancel' }); setReason('') }}>Cancel</button>}
    </div> },
  ]
  const entitlementColumns: Column<AdminLeaveEntitlement & { id: string }>[] = [
    { key: 'person', label: 'Staff', render: row => name(row.staff_id) },
    { key: 'type', label: 'Leave type', render: row => titleCase(row.leave_type) },
    { key: 'year', label: 'Year', render: row => row.year },
    { key: 'allowance', label: 'Allowance', render: row => `${row.allowance_days + row.carry_forward_days + row.adjustment_days} days` },
    { key: 'used', label: 'Used', render: row => `${workspace.requests.filter(item => item.staff_id === row.staff_id && item.leave_type === row.leave_type && item.status === 'approved' && item.pay_treatment === 'paid').reduce((sum, item) => sum + leaveDaysExcludingHolidays(item.starts_on, item.ends_on, item.requested_days, item.branch_id, workspace.holidays, `${row.year}-01-01`, `${row.year}-12-31`), 0)} days` },
  ]
  const holidayColumns: Column<AdminCompanyHoliday>[] = [
    { key: 'date', label: 'Date', render: row => displayDate(row.holiday_date) },
    { key: 'holiday', label: 'Holiday', render: row => row.name },
    { key: 'branch', label: 'Applies to', render: row => row.branch_id ? branchNames.get(row.branch_id) ?? 'Branch' : 'All branches' },
    { key: 'paid', label: 'Pay treatment', render: row => row.is_paid ? 'Paid' : 'Unpaid' },
  ]

  async function decide(event: FormEvent) {
    event.preventDefault()
    if (!selected || busy) return
    setBusy(true); setError(''); setNotice('')
    try {
      await reviewAdminLeave(selected.row, selected.action, reason, selected.action === 'approve' ? decisionPay : undefined)
      setNotice(selected.action === 'approve' ? 'Leave approved.' : selected.action === 'reject' ? 'Leave rejected.' : 'Leave cancelled.')
      setSelected(null); setReason(''); await reload()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Leave decision could not be saved.')
    } finally { setBusy(false) }
  }

  return <div className="admin-leave-management">
    <Panel title="Leave requests" description={loading || riderLoading ? '' : `${workspace.requests.length} requests · ${workspace.requests.filter(row => row.status === 'pending').length} pending`} action={<Button onClick={() => setCreateOpen(true)}>Request leave</Button>}>
      {loading || riderLoading ? <LeaveState loading message="Loading leave requests…" /> : (error || riderError) && !selected ? <LeaveState message={error || riderError} error /> : workspace.requests.length ? <DataTable rows={workspace.requests} columns={leaveColumns} label="Leave requests" /> : <LeaveState title="No leave requests yet" message="Rider requests will appear here when submitted." />}
      {notice && <p className="admin-leave-notice" role="status">{notice}</p>}
    </Panel>
    <Panel title="Leave balances" description="Recorded entitlements for reference; balances do not limit requests or approval.">
      {loading || riderLoading ? <LeaveState loading message="Loading leave balances…" /> : (error || riderError) && !selected ? <LeaveState message="Leave balances could not be loaded." error /> : workspace.entitlements.length ? <DataTable rows={workspace.entitlements.map(row => ({ ...row, id: `${row.staff_id}:${row.branch_id}:${row.leave_type}:${row.year}` }))} columns={entitlementColumns} label="Leave balances" /> : <LeaveState title="No historical entitlement records" message="Leave requests and approvals do not require a balance." />}
    </Panel>
    <Panel title="Company holidays" description="Upcoming branch and company-wide holidays.">
      {loading ? <LeaveState loading message="Loading company holidays…" /> : error && !selected ? <LeaveState message="Company holidays could not be loaded." error /> : upcomingHolidays.length ? <DataTable rows={upcomingHolidays} columns={holidayColumns} label="Company holidays" /> : <LeaveState title="No upcoming holidays" message="Published branch and company holidays will appear here." />}
    </Panel>
    {selected && <Dialog title={`${titleCase(selected.action)} leave request`} onClose={() => { if (!busy) setSelected(null) }} className="admin-dialog">
      <form className="admin-dialog-body" onSubmit={decide}>
        <p>{name(selected.row.staff_id)} · {titleCase(selected.row.leave_type)} · {displayDate(selected.row.starts_on)} – {displayDate(selected.row.ends_on)}</p>
        {selected.action === 'approve' && <Field label="Pay treatment"><select value={decisionPay} onChange={event => setDecisionPay(event.target.value as 'paid' | 'unpaid')}><option value="paid">Paid</option><option value="unpaid">Unpaid</option></select></Field>}
        <Field label={selected.action === 'reject' ? 'Rejection reason' : selected.action === 'approve' ? 'Approval reason' : 'Cancellation reason'}><textarea required minLength={3} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></Field>
        {error && <p className="admin-form-error" role="alert">{error}</p>}
        <div className="admin-form-actions"><Button type="button" variant="secondary" disabled={busy} onClick={() => setSelected(null)}>Cancel</Button><Button type="submit" disabled={busy || reason.trim().length < 3}>{busy ? 'Saving…' : titleCase(selected.action)}</Button></div>
      </form>
    </Dialog>}
    {createOpen && <CreateLeaveDialog staff={staff} branchNames={branchNames} onClose={() => setCreateOpen(false)} onSaved={async () => { setCreateOpen(false); await reload() }} />}
  </div>
}

function LeaveState({ title, message, loading = false, error = false }: { title?: string; message: string; loading?: boolean; error?: boolean }) {
  if (loading) return <AdminSkeleton variant="table" rows={3} />
  return <div className={`admin-leave-state${loading ? ' is-loading' : ''}${error ? ' is-error' : ''}`} role={loading ? 'status' : error ? 'alert' : undefined}>
    {loading && <span className="admin-leave-spinner" aria-hidden="true" />}
    {title && <strong>{title}</strong>}
    <span>{message}</span>
  </div>
}

function CreateLeaveDialog({ staff, branchNames, onClose, onSaved }: { staff: SalaryRider[]; branchNames: Map<string, string>; onClose: () => void; onSaved: () => Promise<void> }) {
  const [staffId, setStaffId] = useState('')
  const [type, setType] = useState('')
  const [startsOn, setStartsOn] = useState('')
  const [endsOn, setEndsOn] = useState('')
  const [pay, setPay] = useState<'paid' | 'unpaid'>('paid')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const selectedStaff = staff.find(row => row.profile_id === staffId)
  async function save(event: FormEvent) {
    event.preventDefault()
    if (!selectedStaff?.profile_id || !selectedStaff.branch_id || !type || !startsOn || !endsOn || endsOn < startsOn || reason.trim().length < 3) return
    setBusy(true); setError('')
    try {
      const { error: insertError } = await getSupabaseClient().from('leave_requests').insert({
        staff_id: selectedStaff.profile_id,
        branch_id: selectedStaff.branch_id,
        leave_type: type,
        starts_on: startsOn,
        ends_on: endsOn,
        requested_days: Math.round((Date.parse(endsOn) - Date.parse(startsOn)) / 86400000) + 1,
        pay_treatment: pay,
        reason: reason.trim(),
      })
      if (insertError) throw new Error(insertError.message)
      await onSaved()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Leave request could not be saved.') }
    finally { setBusy(false) }
  }
  return <Dialog title="Request leave" onClose={onClose} className="admin-dialog"><form className="admin-dialog-body" onSubmit={save}>
    <Field label="Staff member"><select required value={staffId} onChange={event => setStaffId(event.target.value)}><option value="">Choose staff</option>{staff.map(row => <option key={row.id} value={row.profile_id}>{row.name} · {branchNames.get(row.branch_id) ?? 'Branch'}</option>)}</select></Field>
    <div className="admin-form-grid"><Field label="From"><input required type="date" value={startsOn} onChange={event => setStartsOn(event.target.value)} /></Field><Field label="Through"><input required type="date" min={startsOn || undefined} value={endsOn} onChange={event => setEndsOn(event.target.value)} /></Field></div>
    <div className="admin-form-grid"><Field label="Leave type"><select required value={type} onChange={event => setType(event.target.value)}><option value="">Choose leave type</option>{leaveTypes.map(value => <option key={value} value={value}>{titleCase(value)}</option>)}</select></Field><Field label="Pay treatment"><select value={pay} onChange={event => setPay(event.target.value as 'paid' | 'unpaid')}><option value="paid">Paid</option><option value="unpaid">Unpaid</option></select></Field></div>
    <Field label="Reason"><textarea required minLength={3} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></Field>
    {error && <p className="admin-form-error" role="alert">{error}</p>}
    <div className="admin-form-actions"><Button type="button" variant="secondary" disabled={busy} onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !type}>{busy ? 'Saving…' : 'Save request'}</Button></div>
  </form></Dialog>
}
