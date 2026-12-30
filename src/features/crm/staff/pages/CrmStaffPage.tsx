import { CrmSkeleton, CrmSkeletonBar } from '@/features/crm/components/CrmPrimitives'
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import type { Attendance, Leave } from '@/features/management/types'
import { dayKey, shiftDay, displayDate } from '@/utils/date'
import { Icon, type IconName } from '@/components/ui/Icon'
import { useCrm } from '../../context/CrmContext'
import { useCrmAccess } from '../../access/CrmAccessContext'
import { Dialog } from '../../components/CrmDialog'
import { matchesSearch } from '../../utils/filters'
import { approvedLeave, daysBetween, monthRange, validDay, type StaffAttendance, type StaffLeave, type StaffPerson, type StaffState } from './staffData'
import { createCrmLeave, readCrmStaffWorkspace, recordCrmAttendance, subscribeCrmStaff, type CrmAttendanceInput, type CrmLeaveInput } from './crmStaffRepository'
import './crm-staff.css'

type Tab = 'staff' | 'attendance' | 'requests' | 'history'
type AttendanceRow = Omit<Attendance, 'status'> & { branchId: string; status: Attendance['status'] | 'Not marked'; source?: 'punch' | 'manual' }
const tabs: { key: Tab; label: string }[] = [{ key: 'staff', label: 'Staff List' }, { key: 'attendance', label: 'Attendance' }, { key: 'requests', label: 'Leave Requests' }, { key: 'history', label: 'Leave History' }]
const attendanceTarget = (person: StaffPerson | undefined, date = dayKey()) => `${person?.id ?? ''}|${person?.branchId ?? ''}|${date}`

export function CrmStaffPage() {
  const admin = useAdmin(), crm = useCrm(), access = useCrmAccess(), today = dayKey()
  const [people, setPeople] = useState<StaffPerson[]>([]), [state, setState] = useState<StaffState>({ attendance: [], leaves: [] }), stateRef = useRef<StaffState>({ attendance: [], leaves: [] })
  const [loading, setLoading] = useState(true), [loadError, setLoadError] = useState('')
  const [holidays, setHolidays] = useState<{ branchId: string | null; date: string; name: string }[]>([])
  const [tab, setTab] = useState<Tab>('staff'), [scope, setScope] = useState<'month' | 'range' | 'all'>('month'), [month, setMonth] = useState(today.slice(0, 7))
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`), [to, setTo] = useState(today), [availabilityDate, setAvailabilityDate] = useState(today)
  const [team, setTeam] = useState('all'), [personFilter, setPersonFilter] = useState('all'), [statusFilter, setStatusFilter] = useState('all')
  const [personId, setPersonId] = useState<string | null>(null), [leaveId, setLeaveId] = useState<string | null>(null)
  const [attendanceForm, setAttendanceForm] = useState<string | null>(null), [leaveForm, setLeaveForm] = useState<string | null>(null)
  const refresh = useCallback(async () => {
    try {
      const snapshot = await readCrmStaffWorkspace()
      setPeople(snapshot.people.filter(person => access.canBranch(person.branchId)))
      setHolidays(snapshot.holidays)
      const scoped = new Set(snapshot.people.filter(person => access.canBranch(person.branchId)).map(person => person.key))
      const next = { attendance: snapshot.state.attendance.filter(row => scoped.has(`${row.staffId}:${row.branchId}`)), leaves: snapshot.state.leaves.filter(row => scoped.has(`${row.staffId}:${row.branchId}`)) }
      stateRef.current = next; setState(next); setLoadError('')
    } catch (problem) { setLoadError(problem instanceof Error ? problem.message : 'Unable to load CRM staff records from Supabase.') }
    finally { setLoading(false) }
  }, [access.profile, admin.branchId])
  useEffect(() => {
    let timer = 0
    const schedule = () => { window.clearTimeout(timer); timer = window.setTimeout(() => { void refresh() }, 120) }
    void refresh()
    const unsubscribe = subscribeCrmStaff(schedule)
    const poll = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh() }, 30000)
    return () => { window.clearTimeout(timer); window.clearInterval(poll); unsubscribe() }
  }, [refresh])
  const canManage = access.can('staff', 'manage')
  const canManagePerson = (person: StaffPerson | undefined) => !!person && access.can('staff', 'manage', person.branchId)
  const branchName = (branchId: string) => people.find(person => person.branchId === branchId)?.branchName ?? branchId
  const personFor = (id: string, branchId?: string) => people.find(person => person.id === id && (!branchId || person.branchId === branchId))
  const branchPeople = people.filter(person => (admin.branchId === 'all' || person.branchId === admin.branchId) && matchesSearch(crm.search, person.id, person.name, person.phone, person.email, person.role, person.branchName))
  const manageablePeople = branchPeople.filter(person => person.active && canManagePerson(person))
  const filteredPeople = branchPeople.filter(person => (team === 'all' || (team === 'riders' ? person.isRider : !person.isRider)) && (personFilter === 'all' || person.key === personFilter))
  const visibleIds = new Set(filteredPeople.map(person => person.key)), period = scope === 'month' ? monthRange(month) : { from, to }
  const rangeError = scope === 'range' && (!validDay(from) || !validDay(to) || from > to || daysBetween(from, to) > 366) ? 'Choose a valid date range of up to 366 days.' : ''
  const overlaps = (start: string, end: string) => !rangeError && (scope === 'all' || (start <= period.to && end >= period.from))
  const onLeave = (id: string, date = availabilityDate, branchId?: string) => approvedLeave(state.leaves, id, date, branchId)
  function availability(person: StaffPerson) {
    if (!person.active) return 'Inactive'
    if (onLeave(person.id, availabilityDate, person.branchId)) return 'On approved leave'
    if (!person.isRider) return 'Active'
    if (holidays.some(holiday => holiday.date === availabilityDate && (holiday.branchId === null || holiday.branchId === person.branchId))) return 'Branch holiday'
    if (person.riderAvailability === 'off_duty') return 'Off duty'
    return person.riderAvailability === 'available' ? 'Available' : 'Availability not set'
  }
  const shownStaff = filteredPeople.filter(person => statusFilter === 'all' || availability(person) === statusFilter)
  const attendanceRows: AttendanceRow[] = state.attendance.filter(row => visibleIds.has(`${row.staffId}:${row.branchId}`) && overlaps(row.date, row.date)).map(row => approvedLeave(state.leaves, row.staffId, row.date, row.branchId) ? { ...row, status: 'Leave' as const, clockIn: '', clockOut: '' } : row)
  for (const leave of state.leaves.filter(row => row.status === 'Approved' && visibleIds.has(`${row.staffId}:${row.branchId}`) && overlaps(row.from, row.to))) {
    for (let date = leave.from; date <= leave.to && date <= today; date = shiftDay(date, 1)) {
      if (overlaps(date, date) && !attendanceRows.some(row => row.staffId === leave.staffId && row.branchId === leave.branchId && row.date === date)) attendanceRows.push({ id: `LEAVE-${leave.id}-${date}`, staffId: leave.staffId, branchId: leave.branchId, date, status: 'Leave', clockIn: '', clockOut: '' })
    }
  }
  for (const person of filteredPeople.filter(row => row.active)) {
    if (overlaps(today, today) && !attendanceRows.some(row => row.staffId === person.id && row.branchId === person.branchId && row.date === today)) attendanceRows.push({ id: `UNMARKED-${person.id}-${person.branchId}-${today}`, staffId: person.id, branchId: person.branchId, date: today, status: approvedLeave(state.leaves, person.id, today, person.branchId) ? 'Leave' : 'Not marked', clockIn: '', clockOut: '' })
  }
  attendanceRows.sort((a, b) => b.date.localeCompare(a.date) || (personFor(a.staffId, a.branchId)?.name ?? '').localeCompare(personFor(b.staffId, b.branchId)?.name ?? ''))
  const allLeaves = state.leaves.filter(row => visibleIds.has(`${row.staffId}:${row.branchId}`) && overlaps(row.from, row.to)).sort((a, b) => b.from.localeCompare(a.from))
  const requests = allLeaves.filter(row => row.status === 'Pending' || (row.status === 'Approved' && row.to >= today))
  const history = allLeaves.filter(row => row.status === 'Rejected' || row.status === 'Cancelled' || (row.status === 'Approved' && row.to < today))
  const shownAttendance = attendanceRows.filter(row => statusFilter === 'all' || row.status === statusFilter)
  const shownLeaves = (tab === 'history' ? history : requests).filter(row => statusFilter === 'all' || row.status === statusFilter)
  const selectedPerson = people.find(person => person.key === personId), selectedLeave = state.leaves.find(row => row.id === leaveId)
  const selectedFilterPerson = branchPeople.find(person => person.key === personFilter)
  const pendingCount = state.leaves.filter(row => branchPeople.some(person => person.id === row.staffId && person.branchId === row.branchId) && row.status === 'Pending').length
  const riderCount = branchPeople.filter(person => person.isRider && availability(person) === 'Available').length
  function selectTab(next: Tab) { setTab(next); setStatusFilter('all'); if (next === 'history') setScope('all') }
  async function saveAttendance(input: CrmAttendanceInput, reason = 'CRM attendance record') {
    const person = personFor(input.staffId, input.branchId), snapshot = stateRef.current
    if (!canManage || !person?.active) return 'Choose an active person in your assigned branch.'
    if (!validDay(input.date) || input.date > today) return 'Attendance can only be recorded for today or a past date.'
    if (approvedLeave(snapshot.leaves, person.id, input.date, person.branchId) && input.status !== 'Leave') return 'Approved leave covers this date. Cancel the approved leave before marking attendance.'
    if (input.status === 'Leave' && !approvedLeave(snapshot.leaves, person.id, input.date, person.branchId)) return 'An approved leave request is required before marking leave.'
    if (['Present', 'Half day'].includes(input.status) && (!/^\d{2}:\d{2}$/.test(input.clockIn) || !/^\d{2}:\d{2}$/.test(input.clockOut) || input.clockOut <= input.clockIn)) return 'Enter same-day clock-out after clock-in.'
    const previous = snapshot.attendance.find(row => row.staffId === person.id && row.branchId === person.branchId && row.date === input.date)
    try {
      await recordCrmAttendance(input, reason, previous?.version ?? null)
      await refresh()
      setTab('attendance'); setScope('range'); setFrom(input.date); setTo(input.date); setTeam('all'); setPersonFilter(person.key); setStatusFilter('all'); return null
    } catch (problem) { return problem instanceof Error ? problem.message : 'Attendance could not be saved.' }
  }
  async function requestLeave(input: CrmLeaveInput) {
    const person = personFor(input.staffId, input.branchId), snapshot = stateRef.current
    if (!canManage || !person?.active) return 'Choose an active person in your assigned branch.'
    if (!validDay(input.from) || !validDay(input.to) || input.to < input.from || input.reason.trim().length < 3) return 'Choose valid leave dates and provide a reason.'
    if (snapshot.leaves.some(row => row.staffId === input.staffId && row.branchId === input.branchId && ['Pending', 'Approved'].includes(row.status) && row.from <= input.to && row.to >= input.from)) return 'A pending or approved leave request overlaps these dates.'
    try {
      await createCrmLeave({ ...input, reason: input.reason.trim() })
      await refresh()
      setTab('requests'); setScope('all'); setTeam('all'); setPersonFilter(person.key); setStatusFilter('Pending'); return null
    } catch (problem) { return problem instanceof Error ? problem.message : 'Leave request could not be submitted.' }
  }
  const actions = (row: StaffLeave) => <div className="cs-row-actions"><button type="button" className="cs-view" onClick={() => setLeaveId(row.id)}>View</button></div>
  const leaveColumns: StaffColumn<StaffLeave>[] = [
    { key: 'person', label: 'Staff member', render: row => <StaffIdentity person={personFor(row.staffId, row.branchId)} branch={branchName(row.branchId)} /> },
    { key: 'dates', label: 'Leave dates', render: row => <><strong>{displayDate(row.from, true)} – {displayDate(row.to, true)}</strong><small>{daysBetween(row.from, row.to)} days · {row.leaveType} · {row.type}</small></> },
    { key: 'reason', label: 'Request reason', render: row => <span className="cs-reason">{row.reason}</span> },
    { key: 'status', label: 'Status', render: row => <StaffStatus status={row.status} /> },
    { key: 'decision', label: 'Decision reason', render: row => <span className="cs-reason">{row.events.filter(event => event.status !== 'Pending').at(-1)?.reason ?? 'Awaiting review'}</span> },
    { key: 'actions', label: 'Actions', render: actions },
  ]
  const tableKey = `${tab}-${scope}-${month}-${from}-${to}-${admin.branchId}-${team}-${personFilter}-${statusFilter}-${crm.search}`
  return <div className="crm-staff-page">
    <div className="cs-summary" aria-label="Staff overview">{[
      { label: 'Team members', value: branchPeople.length, icon: 'users' as IconName, action: () => { selectTab('staff'); setTeam('all'); setPersonFilter('all') }, note: 'Staff and riders' },
      { label: 'Present today', value: state.attendance.filter(row => branchPeople.some(person => person.id === row.staffId && person.branchId === row.branchId) && row.date === today && ['Present', 'Half day'].includes(row.status) && !approvedLeave(state.leaves, row.staffId, today, row.branchId)).length, icon: 'checkCircle' as IconName, action: () => { selectTab('attendance'); setTeam('all'); setPersonFilter('all'); setScope('range'); setFrom(today); setTo(today) }, note: displayDate(today, true) },
      { label: 'Pending requests', value: pendingCount, icon: 'clock' as IconName, action: () => { selectTab('requests'); setTeam('all'); setPersonFilter('all'); setScope('all'); setStatusFilter('Pending') }, note: 'Awaiting decision' },
      { label: 'Riders available', value: riderCount, icon: 'truck' as IconName, action: () => { selectTab('staff'); setTeam('riders'); setPersonFilter('all'); setStatusFilter('Available') }, note: displayDate(availabilityDate, true) },
    ].map(item => <button type="button" className="cs-metric" key={item.label} onClick={item.action}><span><span>{item.label}</span><Icon name={item.icon} size={18} /></span><strong>{loading ? <CrmSkeletonBar label={`Loading ${item.label}`} /> : item.value}</strong><small>{item.note}</small></button>)}</div>
    <section className="cs-workspace" aria-label="Branch staff management">
      <header className="cs-heading"><div><h2>Branch team</h2><p>People, attendance and leave in one place</p></div><div className="cs-heading-actions">{manageablePeople.length > 0 && <><button type="button" className="crm-button crm-button-light" onClick={() => setAttendanceForm(attendanceTarget(selectedFilterPerson && canManagePerson(selectedFilterPerson) ? selectedFilterPerson : manageablePeople[0], scope === 'all' || !validDay(period.to) || period.to > today ? today : period.to))}>Mark attendance</button><button type="button" className="crm-button crm-button-blue" onClick={() => setLeaveForm(selectedFilterPerson && canManagePerson(selectedFilterPerson) ? selectedFilterPerson.key : '')}>Request leave</button></>}</div></header>
      <div className="cs-tabs" role="group" aria-label="Staff sections">{tabs.map(item => <button type="button" key={item.key} aria-pressed={tab === item.key} onClick={() => selectTab(item.key)}>{item.label}{item.key === 'requests' && pendingCount > 0 && <span>{pendingCount}</span>}</button>)}</div>
      <div className="cs-filters"><label>Team<select value={team} onChange={event => { setTeam(event.target.value); setPersonFilter('all') }}><option value="all">All staff & riders</option><option value="staff">Branch staff</option><option value="riders">Riders</option></select></label><label>Person<select value={personFilter} onChange={event => setPersonFilter(event.target.value)}><option value="all">Everyone</option>{branchPeople.filter(person => team === 'all' || (team === 'riders' ? person.isRider : !person.isRider)).map(person => <option key={person.key} value={person.key}>{person.name} · {person.branchName}</option>)}</select></label>
        {tab === 'staff' ? <><label>Availability on<input type="date" required value={availabilityDate} onChange={event => { if (validDay(event.target.value)) setAvailabilityDate(event.target.value) }} /></label><label>Availability<select value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="all">All statuses</option>{['Available', 'On approved leave', 'Off duty', 'Availability not set', 'Branch holiday', 'Active', 'Inactive'].map(value => <option key={value}>{value}</option>)}</select></label></> : <><label>Period<select value={scope} onChange={event => setScope(event.target.value as typeof scope)}><option value="month">Month</option><option value="range">Date range</option><option value="all">All dates</option></select></label>{scope === 'month' && <label>Month<input type="month" required value={month} onChange={event => { if (/^\d{4}-(0[1-9]|1[0-2])$/.test(event.target.value)) setMonth(event.target.value) }} /></label>}{scope === 'range' && <><label>From<input type="date" required value={from} onChange={event => setFrom(event.target.value)} /></label><label>To<input type="date" required min={from} value={to} onChange={event => setTo(event.target.value)} /></label></>}
        <label>Status<select value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="all">All statuses</option>{(tab === 'attendance' ? ['Present', 'Absent', 'Half day', 'Leave', 'Not marked'] : tab === 'requests' ? ['Pending', 'Approved'] : ['Approved', 'Rejected', 'Cancelled']).map(status => <option key={status}>{status}</option>)}</select></label></>}
        <button type="button" className="cs-reset" onClick={() => { setTeam('all'); setPersonFilter('all'); setStatusFilter('all'); setScope(tab === 'history' ? 'all' : 'month'); setMonth(today.slice(0, 7)); setFrom(`${today.slice(0, 7)}-01`); setTo(today); setAvailabilityDate(today); crm.setSearch('') }}>Reset</button>
      </div>
      {rangeError && <p className="cs-error" role="alert">{rangeError}</p>}
      {loadError && <p className="cs-error" role="alert">{loadError} <button type="button" className="cs-reset" onClick={() => void refresh()}>Retry</button></p>}
      {loading && <CrmSkeleton variant="rows" rows={5} />}
      <div className="cs-caption"><span>{tab === 'staff' ? 'Availability reflects live rider status and approved leave for the selected day.' : rangeError ? 'Invalid date range' : scope === 'all' ? 'All dates' : `Leave dates / attendance: ${displayDate(period.from, true)} – ${displayDate(period.to, true)}`}</span>{!canManage && <span>View only</span>}</div>
      {!loading && !loadError && (tab === 'staff' ? <StaffTable key={tableKey} rows={shownStaff} label="Branch staff list" columns={[
        { key: 'name', label: 'Staff member', render: person => <StaffIdentity person={person} branch={person.branchName} /> },
        { key: 'role', label: 'Role', render: person => person.role },
        { key: 'contact', label: 'Contact', render: person => <a href={`tel:${person.phone}`}>{person.phone}</a> },
        { key: 'availability', label: 'Availability', render: person => <><StaffStatus status={availability(person)} />{onLeave(person.id, availabilityDate, person.branchId) && <small>Until {displayDate(onLeave(person.id, availabilityDate, person.branchId)!.to, true)}</small>}{holidays.find(holiday => holiday.date === availabilityDate && (holiday.branchId === null || holiday.branchId === person.branchId)) && <small>{holidays.find(holiday => holiday.date === availabilityDate && (holiday.branchId === null || holiday.branchId === person.branchId))?.name}</small>}</> },
        { key: 'actions', label: 'Details', render: person => <button type="button" className="cs-view" onClick={() => setPersonId(person.key)}>View profile</button> },
      ]} /> : tab === 'attendance' ? <StaffTable key={tableKey} rows={shownAttendance} label="Staff attendance register" columns={[
        { key: 'name', label: 'Staff member', render: row => <StaffIdentity person={personFor(row.staffId, row.branchId)} branch={branchName(row.branchId)} /> },
        { key: 'date', label: 'Date', render: row => displayDate(row.date) }, { key: 'status', label: 'Attendance', render: row => <StaffStatus status={row.status} /> },
        { key: 'in', label: 'Clock in', render: row => row.clockIn || '—' }, { key: 'out', label: 'Clock out', render: row => row.clockOut || '—' },
        { key: 'source', label: 'Source', render: row => row.source === 'punch' ? 'Partner App punch' : row.source === 'manual' ? 'Manual entry' : '—' },
        { key: 'actions', label: 'Action', render: row => { const person = personFor(row.staffId, row.branchId); return person?.active && canManagePerson(person) ? <button type="button" className="cs-view" onClick={() => setAttendanceForm(attendanceTarget(person, row.date))}>Update</button> : 'View only' } },
      ]} /> : <StaffTable key={tableKey} rows={shownLeaves} columns={leaveColumns} label={tab === 'history' ? 'Previous leave history' : 'Leave requests'} />)}
    </section>
    {selectedPerson && <Dialog title={selectedPerson.name} className="crm-record-popup cs-dialog" onClose={() => setPersonId(null)}>
      <div className="cs-profile"><div className="cs-profile-heading"><div><strong>{selectedPerson.role}</strong><p>{branchName(selectedPerson.branchId)}</p></div><StaffStatus status={availability(selectedPerson)} /></div>
        <dl className="cs-details"><div><dt>Phone</dt><dd><a href={`tel:${selectedPerson.phone}`}>{selectedPerson.phone}</a></dd></div><div><dt>Availability date</dt><dd>{displayDate(availabilityDate)}</dd></div>{selectedPerson.email && <div><dt>Email</dt><dd>{selectedPerson.email}</dd></div>}{onLeave(selectedPerson.id) && <div><dt>Approved leave</dt><dd>{displayDate(onLeave(selectedPerson.id)!.from)} – {displayDate(onLeave(selectedPerson.id)!.to)}</dd></div>}</dl>
        {canManagePerson(selectedPerson) && selectedPerson.active && <div className="cs-heading-actions"><button type="button" className="crm-button crm-button-light" onClick={() => setAttendanceForm(attendanceTarget(selectedPerson))}>Mark attendance</button><button type="button" className="crm-button crm-button-blue" onClick={() => setLeaveForm(selectedPerson.key)}>Request leave</button></div>}
      </div>
      <h3 className="cs-dialog-section">Recent attendance</h3><StaffTable rows={state.attendance.filter(row => row.staffId === selectedPerson.id && row.branchId === selectedPerson.branchId).sort((a, b) => b.date.localeCompare(a.date))} columns={[{ key: 'date', label: 'Date', render: row => displayDate(row.date) }, { key: 'status', label: 'Attendance', render: row => <StaffStatus status={row.status} /> }, { key: 'time', label: 'Punches', render: row => `${row.clockIn || '—'} – ${row.clockOut || '—'}` }, { key: 'source', label: 'Source', render: row => row.source === 'punch' ? 'Partner App punch' : row.source === 'manual' ? 'Manual entry' : '—' }]} label="Person attendance history" />
      <h3 className="cs-dialog-section">Previous & upcoming leave</h3><StaffTable rows={state.leaves.filter(row => row.staffId === selectedPerson.id && row.branchId === selectedPerson.branchId).sort((a, b) => b.from.localeCompare(a.from))} columns={leaveColumns.filter(column => column.key !== 'person')} label="Person leave history" />
    </Dialog>}
    {selectedLeave && <Dialog title="Leave request details" className="cs-dialog" onClose={() => setLeaveId(null)}><div className="cs-profile"><StaffIdentity person={personFor(selectedLeave.staffId, selectedLeave.branchId)} branch={branchName(selectedLeave.branchId)} /><dl className="cs-details"><div><dt>Leave dates</dt><dd>{displayDate(selectedLeave.from)} – {displayDate(selectedLeave.to)}</dd></div><div><dt>Duration / type</dt><dd>{daysBetween(selectedLeave.from, selectedLeave.to)} days · {selectedLeave.leaveType} · {selectedLeave.type}</dd></div><div><dt>Request reason</dt><dd>{selectedLeave.reason}</dd></div><div><dt>Status</dt><dd><StaffStatus status={selectedLeave.status} /></dd></div></dl><h3>Decision history</h3><ol className="cs-audit">{selectedLeave.events.map((event, index) => <li key={`${event.at}-${index}`}><StaffStatus status={event.status} /><p>{event.reason}</p><small>{event.actor} · {displayDate(event.at)}</small></li>)}</ol></div></Dialog>}
    {attendanceForm !== null && <AttendanceDialog people={manageablePeople} initial={attendanceForm} attendance={state.attendance} leaves={state.leaves} onClose={() => setAttendanceForm(null)} onSave={saveAttendance} />}
    {leaveForm !== null && <LeaveRequestDialog people={manageablePeople} initial={leaveForm} onClose={() => setLeaveForm(null)} onSave={requestLeave} />}
  </div>
}

type StaffColumn<T> = { key: string; label: string; render: (row: T) => ReactNode }
function StaffTable<T extends { id: string }>({ rows, columns, label }: { rows: T[]; columns: StaffColumn<T>[]; label: string }) {
  const [requested, setPage] = useState(1), size = 5, pages = Math.max(1, Math.ceil(rows.length / size)), page = Math.min(requested, pages)
  if (!rows.length) return <div className="cs-empty"><Icon name="users" size={26} /><strong>No matching records</strong><span>Try another person, status or date range.</span></div>
  return <><div className="cs-table-wrap"><table className="cs-table"><caption className="sr-only">{label}</caption><thead><tr>{columns.map(column => <th key={column.key} scope="col">{column.label}</th>)}</tr></thead><tbody>{rows.slice((page - 1) * size, page * size).map(row => <tr key={row.id}>{columns.map(column => <td key={column.key} data-label={column.label}>{column.render(row)}</td>)}</tr>)}</tbody></table></div><footer className="cs-pagination"><span aria-live="polite">{(page - 1) * size + 1}–{Math.min(page * size, rows.length)} of {rows.length}</span><div><button type="button" disabled={page === 1} aria-label={`Previous page of ${label}`} onClick={() => setPage(page - 1)}>‹</button><span>{page} / {pages}</span><button type="button" disabled={page === pages} aria-label={`Next page of ${label}`} onClick={() => setPage(page + 1)}>›</button></div></footer></>
}
function StaffIdentity({ person, branch }: { person: StaffPerson | undefined; branch: string }) { return <span className="cs-identity"><strong>{person?.name ?? 'Staff member'}</strong><small>{person?.role ?? 'Staff'} · {branch}</small></span> }
function StaffStatus({ status }: { status: string }) { const tone = ['Approved', 'Present', 'Available', 'Active'].includes(status) ? 'green' : ['Rejected', 'Absent', 'Inactive', 'Off duty'].includes(status) ? 'red' : ['Pending', 'On approved leave', 'Leave', 'Half day'].includes(status) ? 'amber' : 'neutral'; return <span className={`cs-status is-${tone}`}>{status}</span> }

function AttendanceDialog({ people, initial, attendance, leaves, onClose, onSave }: { people: StaffPerson[]; initial: string; attendance: StaffAttendance[]; leaves: StaffLeave[]; onClose: () => void; onSave: (input: CrmAttendanceInput, reason?: string) => Promise<string | null> }) {
  const [requestedId = '', requestedBranch = '', initialDate = dayKey()] = initial.split('|')
  const initialPerson = people.find(person => person.id === requestedId && person.branchId === requestedBranch) ?? people[0]
  const [personKey, setPersonKey] = useState(initialPerson?.key ?? ''), [date, setDate] = useState(initialDate), [error, setError] = useState('')
  const person = people.find(item => item.key === personKey)
  const currentRow = attendance.find(row => row.staffId === person?.id && row.branchId === person?.branchId && row.date === date)
  const isOnLeave = !!person && !!approvedLeave(leaves, person.id, date, person.branchId)
  const [status, setStatus] = useState<Attendance['status']>(isOnLeave ? 'Leave' : currentRow?.status ?? 'Present'), [clockIn, setClockIn] = useState(currentRow?.clockIn || '09:00'), [clockOut, setClockOut] = useState(currentRow?.clockOut || '18:00')
  function select(nextKey: string, day: string) {
    const nextPerson = people.find(item => item.key === nextKey)
    const row = attendance.find(item => item.staffId === nextPerson?.id && item.branchId === nextPerson?.branchId && item.date === day)
    setPersonKey(nextKey); setDate(day); setStatus(nextPerson && approvedLeave(leaves, nextPerson.id, day, nextPerson.branchId) ? 'Leave' : row?.status ?? 'Present'); setClockIn(row?.clockIn || '09:00'); setClockOut(row?.clockOut || '18:00'); setError('')
  }
  async function submit(event: FormEvent) { event.preventDefault(); if (!person) { setError('Choose a staff member.'); return } setError(''); const result = await onSave({ staffId: person.id, branchId: person.branchId, date, status, clockIn, clockOut }); if (result) setError(result); else onClose() }
  return <Dialog title="Record attendance" className="cs-dialog" onClose={onClose}><form className="crm-form" onSubmit={submit}><label>Staff member<select required value={personKey} onChange={event => select(event.target.value, date)}><option value="">Choose staff or rider</option>{people.map(item => <option key={item.key} value={item.key}>{item.name} · {item.role} · {item.branchName}</option>)}</select></label><div className="crm-form-grid"><label>Date<input type="date" required max={dayKey()} value={date} onChange={event => select(personKey, event.target.value)} /></label><label>Attendance<select value={status} onChange={event => setStatus(event.target.value as Attendance['status'])}>{['Present', 'Absent', 'Half day', 'Leave'].map(value => <option key={value}>{value}</option>)}</select></label></div>{['Present', 'Half day'].includes(status) && <div className="crm-form-grid"><label>Clock in<input type="time" required value={clockIn} onChange={event => setClockIn(event.target.value)} /></label><label>Clock out<input type="time" required min={clockIn} value={clockOut} onChange={event => setClockOut(event.target.value)} /></label></div>}{isOnLeave && <p>Approved leave covers this date.</p>}{error && <p className="cs-error" role="alert">{error}</p>}<FormActions onClose={onClose} label="Save attendance" disabled={!people.length} /></form></Dialog>
}
function LeaveRequestDialog({ people, initial, onClose, onSave }: { people: StaffPerson[]; initial: string; onClose: () => void; onSave: (input: CrmLeaveInput) => Promise<string | null> }) {
  const initialPerson = people.find(person => person.key === initial) ?? people[0]
  const [personKey, setPersonKey] = useState(initialPerson?.key ?? ''), [from, setFrom] = useState(dayKey()), [to, setTo] = useState(dayKey()), [leaveType, setLeaveType] = useState('casual'), [type, setType] = useState<Leave['type']>('Paid'), [reason, setReason] = useState(''), [error, setError] = useState('')
  const person = people.find(item => item.key === personKey)
  async function submit(event: FormEvent) { event.preventDefault(); if (!person) { setError('Choose a staff member.'); return } setError(''); const result = await onSave({ staffId: person.id, branchId: person.branchId, from, to, leaveType, type, reason }); if (result) setError(result); else onClose() }
  return <Dialog title="Request staff leave" className="cs-dialog" onClose={onClose}><form className="crm-form" onSubmit={submit}><label>Staff member<select required value={personKey} onChange={event => setPersonKey(event.target.value)}><option value="">Choose staff or rider</option>{people.map(item => <option key={item.key} value={item.key}>{item.name} · {item.role} · {item.branchName}</option>)}</select></label><div className="crm-form-grid"><label>From<input type="date" required value={from} onChange={event => { setFrom(event.target.value); if (event.target.value > to) setTo(event.target.value) }} /></label><label>To<input type="date" required min={from} value={to} onChange={event => setTo(event.target.value)} /></label></div><div className="crm-form-grid"><label>Leave type<select required value={leaveType} onChange={event => setLeaveType(event.target.value)}><option value="casual">Casual Leave</option><option value="sick">Sick Leave</option><option value="paid_off">Paid Off</option></select></label><label>Pay treatment<select value={type} onChange={event => setType(event.target.value as Leave['type'])}><option>Paid</option><option>Unpaid</option></select></label></div><label>Request reason<textarea required minLength={3} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></label><p>Admin reviews and approves leave requests. Approved leave changes rider availability on those dates.</p>{error && <p className="cs-error" role="alert">{error}</p>}<FormActions onClose={onClose} label="Submit request" disabled={!people.length} /></form></Dialog>
}
function FormActions({ onClose, label, disabled = false }: { onClose: () => void; label: string; disabled?: boolean }) { return <div className="crm-dialog-actions"><button type="button" className="crm-button crm-button-light" onClick={onClose}>Close</button><button type="submit" className="crm-button crm-button-blue" disabled={disabled}>{label}</button></div> }
