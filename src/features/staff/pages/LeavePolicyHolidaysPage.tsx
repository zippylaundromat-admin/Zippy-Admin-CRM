import { AdminSkeleton } from '@/components/admin/Primitives'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { Dialog } from '@/components/admin/AdminDialog'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { Field, PageHeading, Panel } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { registerAdminRefresh } from '@/features/admin/context/adminRefreshRegistry'
import { displayDate } from '@/utils/date'
import { subscribeAdminLeave } from '../data/leaveRepository'
import { approvedPaidDays, manageCompanyHoliday, readLeavePolicyRiders, readLeavePolicyWorkspace, saveRiderLeaveLimits, type LeavePolicyWorkspace, type ManagedHoliday } from '../data/leavePolicyRepository'
import type { SalaryRider } from '../data/salaryRepository'
import './staff-hub.css'
import './leave-policy-holidays.css'

const types = [{ key: 'casual', label: 'Casual Leave' }, { key: 'sick', label: 'Sick Leave' }, { key: 'paid_off', label: 'Paid Offs' }] as const
const empty: LeavePolicyWorkspace = { entitlements: [], approved: [], holidays: [] }
const initialYear = new Date().getFullYear()

export function LeavePolicyHolidaysPage() {
  const admin = useAdmin()
  const [riderRows, setRiderRows] = useState<SalaryRider[]>([])
  const [riderLoading, setRiderLoading] = useState(true)
  const [riderError, setRiderError] = useState('')
  const [year, setYear] = useState(initialYear)
  const [riderId, setRiderId] = useState('')
  const [workspace, setWorkspace] = useState<LeavePolicyWorkspace>(empty)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [limits, setLimits] = useState({ casual: '0', sick: '0', paid_off: '0' })
  const [editing, setEditing] = useState<ManagedHoliday | null>(null)
  const [deleting, setDeleting] = useState<ManagedHoliday | null>(null)
  const [holidayDate, setHolidayDate] = useState('')
  const [holidayName, setHolidayName] = useState('')
  const [holidayBranch, setHolidayBranch] = useState(admin.branchId === 'all' ? '' : admin.branchId)
  const [holidayPaid, setHolidayPaid] = useState(true)

  const reload = useCallback(async () => {
    if (year < 2000 || year > 2200) return false
    try { setWorkspace(await readLeavePolicyWorkspace(year, admin.branchId)); setError(''); return true }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Leave policy and holidays could not be loaded.'); return false }
    finally { setLoading(false) }
  }, [year, admin.branchId])

  useEffect(() => {
    if (year < 2000 || year > 2200) { setLoading(false); return }
    setLoading(true)
    const unregister = registerAdminRefresh(async () => {
      const workspaceLoaded = await reload()
      try { setRiderRows(await readLeavePolicyRiders()); setRiderError(''); return workspaceLoaded }
      catch (cause) { setRiderError(cause instanceof Error ? cause.message : 'Riders could not be loaded.'); return false }
    })
    void reload()
    const unsubscribe = subscribeAdminLeave(() => { void reload() })
    return () => { unregister(); unsubscribe() }
  }, [reload])

  useEffect(() => {
    let active = true
    setRiderLoading(true)
    void readLeavePolicyRiders().then(rows => {
      if (!active) return
      setRiderRows(rows); setRiderError('')
    }).catch(cause => {
      if (!active) return
      setRiderError(cause instanceof Error ? cause.message : 'Riders could not be loaded.')
    }).finally(() => { if (active) setRiderLoading(false) })
    return () => { active = false }
  }, [admin.branchId])

  const riders = riderRows.filter(row => admin.branchId === 'all' || row.branch_id === admin.branchId)
  useEffect(() => {
    if (!riders.some(row => row.profile_id === riderId)) setRiderId(riders[0]?.profile_id ?? '')
  }, [riderId, riders.map(row => row.profile_id).join('|')])
  useEffect(() => {
    if (admin.branchId !== 'all') { setHolidayBranch(admin.branchId); setEditing(null) }
  }, [admin.branchId])
  const rider = riders.find(row => row.profile_id === riderId)
  useEffect(() => {
    const value = (type: string) => String(workspace.entitlements.find(row => row.staff_id === riderId && row.leave_type === type)?.allowance_days ?? 0)
    setLimits({ casual: value('casual'), sick: value('sick'), paid_off: value('paid_off') })
  }, [workspace.entitlements, riderId, year])

  const branchName = (id: string | null) => id ? admin.state.branches.find(row => row.id === id)?.name ?? 'Branch' : 'All branches'
  const personName = (id: string) => riderRows.find(row => row.profile_id === id)?.name ?? 'Rider'
  const selectedEntitlements = workspace.entitlements.filter(row => row.staff_id === riderId)
  const limitRows = workspace.entitlements.filter(row => riders.some(rider => rider.profile_id === row.staff_id)).map(row => ({
    ...row, id: `${row.staff_id}-${row.leave_type}-${row.year}`,
    used: approvedPaidDays(workspace, row.staff_id, row.leave_type, year),
  }))
  const limitColumns: Column<typeof limitRows[number]>[] = [
    { key: 'rider', label: 'Rider', render: row => personName(row.staff_id) },
    { key: 'branch', label: 'Branch', render: row => branchName(row.branch_id) },
    { key: 'type', label: 'Leave type', render: row => types.find(type => type.key === row.leave_type)?.label ?? row.leave_type },
    { key: 'limit', label: 'Yearly limit', render: row => `${Number(row.allowance_days) + Number(row.carry_forward_days) + Number(row.adjustment_days)} days` },
    { key: 'used', label: 'Paid used', render: row => `${row.used} days` },
    { key: 'remaining', label: 'Remaining', render: row => `${Number(row.allowance_days) + Number(row.carry_forward_days) + Number(row.adjustment_days) - row.used} days` },
  ]
  const holidayColumns: Column<ManagedHoliday>[] = [
    { key: 'date', label: 'Date', render: row => displayDate(row.holiday_date) },
    { key: 'name', label: 'Holiday', render: row => row.name },
    { key: 'branch', label: 'Applies to', render: row => branchName(row.branch_id) },
    { key: 'paid', label: 'Type', render: row => row.is_paid ? 'Paid' : 'Unpaid' },
    { key: 'actions', label: 'Actions', render: row => <div className="leave-policy-actions">
      {(admin.branchId === 'all' || row.branch_id === admin.branchId) && <><button type="button" onClick={() => editHoliday(row)}>Edit</button><button type="button" onClick={() => setDeleting(row)}>Delete</button></>}
    </div> },
  ]

  async function saveLimits(event: FormEvent) {
    event.preventDefault()
    if (!rider?.profile_id || !rider.branch_id || busy) return
    setBusy(true); setError(''); setNotice('')
    try {
      await saveRiderLeaveLimits({ staffId: rider.profile_id, branchId: rider.branch_id, year,
        casual: Number(limits.casual), sick: Number(limits.sick), paidOff: Number(limits.paid_off) })
      setNotice('Yearly leave limits saved.'); await reload()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Leave limits could not be saved.') }
    finally { setBusy(false) }
  }

  function editHoliday(row: ManagedHoliday) {
    setEditing(row); setHolidayDate(row.holiday_date); setHolidayName(row.name)
    setHolidayBranch(row.branch_id ?? ''); setHolidayPaid(row.is_paid); setError(''); setNotice('')
  }
  function clearHoliday() {
    setEditing(null); setHolidayDate(''); setHolidayName('')
    setHolidayBranch(admin.branchId === 'all' ? '' : admin.branchId); setHolidayPaid(true)
  }
  async function saveHoliday(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError(''); setNotice('')
    try {
      await manageCompanyHoliday({ action: editing ? 'update' : 'create', ...(editing ? { row: editing } : {}),
        branchId: holidayBranch || null, date: holidayDate, name: holidayName.trim(), paid: holidayPaid })
      setNotice(editing ? 'Holiday updated.' : 'Holiday added.'); clearHoliday(); await reload()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Holiday could not be saved.') }
    finally { setBusy(false) }
  }
  async function deleteHoliday() {
    if (!deleting || busy) return
    setBusy(true); setError(''); setNotice('')
    try { await manageCompanyHoliday({ action: 'delete', row: deleting }); setNotice('Holiday deleted.'); setDeleting(null); clearHoliday(); await reload() }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Holiday could not be deleted.'); setDeleting(null) }
    finally { setBusy(false) }
  }

  return <div className="staff-workspace staff-leave-policy-page">
    <AdminBackButton to="/staff">Back to Staff Management</AdminBackButton>
    <PageHeading eyebrow="STAFF MANAGEMENT" title="Leave Policy & Holidays" description="Set yearly rider limits and publish company holidays." />
    {error && <p className="admin-form-error" role="alert">{error}</p>}
    {notice && <p className="leave-policy-notice" role="status">{notice}</p>}
    <Panel title="Yearly leave limits" description="Limits are informational. Admin can still approve extra days as Paid or Unpaid.">
      <form className="leave-policy-form" onSubmit={saveLimits}>
        <div className="leave-policy-grid"><Field label="Rider"><select required value={riderId} onChange={event => setRiderId(event.target.value)}><option value="">Choose rider</option>{riders.map(row => <option key={row.profile_id!} value={row.profile_id!}>{row.name} · {branchName(row.branch_id)}</option>)}</select></Field>
          <Field label="Year"><input required type="number" min="2000" max="2200" value={year} onChange={event => setYear(Number(event.target.value))} /></Field></div>
        <div className="leave-policy-grid leave-policy-three">{types.map(type => <Field key={type.key} label={`${type.label} days`}><input required type="number" min="0" max="9999.99" step="0.5" value={limits[type.key]} onChange={event => setLimits(current => ({ ...current, [type.key]: event.target.value }))} /></Field>)}</div>
        {rider && <p className="leave-policy-hint">{selectedEntitlements.length ? 'Saved limits are shown below.' : 'No limits saved for this rider and year.'}</p>}
        <div className="leave-policy-form-actions"><Button type="submit" disabled={busy || loading || riderLoading || !!riderError || !rider || year < 2000 || year > 2200}>{busy ? 'Saving…' : 'Save limits'}</Button></div>
      </form>
      {loading || riderLoading ? <AdminSkeleton variant="table" /> : riderError ? <p className="leave-policy-state" role="alert">{riderError}</p> : !riders.length ? <p className="leave-policy-state">No active riders are available in this branch.</p> : limitRows.length ? <DataTable rows={limitRows} columns={limitColumns} label="Yearly rider leave limits" pageSize={12} /> : <p className="leave-policy-state">No yearly limits have been saved yet.</p>}
    </Panel>
    <Panel title="Company holidays" description="Add or update holidays for all branches or one branch.">
      <form className="leave-policy-form" onSubmit={saveHoliday}>
        <div className="leave-policy-grid leave-policy-holiday-grid">
          <Field label="Date"><input required type="date" min={`${year}-01-01`} max={`${year}-12-31`} value={holidayDate} onChange={event => setHolidayDate(event.target.value)} /></Field>
          <Field label="Holiday name"><input required minLength={2} maxLength={120} value={holidayName} onChange={event => setHolidayName(event.target.value)} /></Field>
          <Field label="Applies to"><select value={holidayBranch} disabled={admin.branchId !== 'all'} onChange={event => setHolidayBranch(event.target.value)}>{admin.branchId === 'all' && <option value="">All branches</option>}{admin.state.branches.filter(row => admin.branchId === 'all' || row.id === admin.branchId).map(row => <option key={row.id} value={row.id}>{row.name}</option>)}</select></Field>
          <Field label="Pay treatment"><select value={holidayPaid ? 'paid' : 'unpaid'} onChange={event => setHolidayPaid(event.target.value === 'paid')}><option value="paid">Paid</option><option value="unpaid">Unpaid</option></select></Field>
        </div>
        <div className="leave-policy-form-actions">{editing && <Button type="button" variant="secondary" onClick={clearHoliday}>Cancel edit</Button>}<Button type="submit" disabled={busy || loading || year < 2000 || year > 2200 || !holidayDate || holidayName.trim().length < 2}>{busy ? 'Saving…' : editing ? 'Save holiday' : 'Add holiday'}</Button></div>
      </form>
      {loading ? <AdminSkeleton variant="table" /> : workspace.holidays.length ? <DataTable rows={workspace.holidays} columns={holidayColumns} label="Company holidays" pageSize={12} /> : <p className="leave-policy-state">No holidays are published for this year.</p>}
    </Panel>
    {deleting && <Dialog title="Delete holiday?" onClose={() => { if (!busy) setDeleting(null) }} className="admin-dialog"><div className="admin-dialog-body"><p>{deleting.name} · {displayDate(deleting.holiday_date)}</p><div className="admin-form-actions"><Button type="button" variant="secondary" disabled={busy} onClick={() => setDeleting(null)}>Cancel</Button><Button type="button" disabled={busy} onClick={() => void deleteHoliday()}>{busy ? 'Deleting…' : 'Delete holiday'}</Button></div></div></Dialog>}
  </div>
}
