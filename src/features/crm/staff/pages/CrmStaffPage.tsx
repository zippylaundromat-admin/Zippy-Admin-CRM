import { Link } from 'react-router-dom'
import { AttendanceEvidence, BranchCalendar, StaffEvidence } from '../../branch/StaffEvidence'
import { closureReason } from '../../branch/store'
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useManagement } from '@/features/management/context/ManagementContext'
import { text, type Attendance, type Leave } from '@/features/management/types'
import { dayKey, shiftDay, displayDate, makeId } from '@/utils/date'
import { Icon, type IconName } from '@/components/ui/Icon'
import { useCrm } from '../../context/CrmContext'
import { useCrmAccess } from '../../access/CrmAccessContext'
import { Dialog } from '../../components/CrmDialog'
import { matchesSearch } from '../../utils/filters'
import { markManualAttendance, approvedLeave, daysBetween, loadStaffState, monthRange, persistStaffState, validDay, type StaffLeave, type StaffPerson, type StaffState } from './staffData'
import './crm-staff.css'

type Tab = 'staff' | 'attendance' | 'requests' | 'history'
type AttendanceRow = Omit<Attendance, 'status'> & { status: Attendance['status'] | 'Not marked' }
const tabs: { key: Tab; label: string }[] = [{ key: 'staff', label: 'Staff List' }, { key: 'attendance', label: 'Attendance' }, { key: 'requests', label: 'Leave Requests' }, { key: 'history', label: 'Leave History' }]

export function CrmStaffPage() {
  const admin = useAdmin(), management = useManagement(), crm = useCrm(), access = useCrmAccess(), today = dayKey()
  const people: StaffPerson[] = [
    ...management.state.records.staff.map(row => ({ id: row.id, name: text(row, 'name'), phone: text(row, 'phone'), email: text(row, 'email'), branchId: text(row, 'branchId'), role: text(management.state.records.permissions.find(role => role.id === text(row, 'roleId')) ?? { id: '' }, 'name') || 'Branch staff', isRider: false, active: text(row, 'status') === 'Active', offDuty: false, capacity: 0 })),
    ...admin.state.agents.map(row => ({ id: row.id, name: row.name, phone: row.phone, email: '', branchId: row.branchId, role: 'Rider', isRider: true, active: true, offDuty: row.status === 'Off duty', capacity: row.capacity })),
  ].filter(row => access.canBranch(row.branchId))
  const [state, setState] = useState<StaffState>(() => loadStaffState(people, management.state.attendance, management.state.leaves)), stateRef = useRef(state)
  const [tab, setTab] = useState<Tab>('staff'), [scope, setScope] = useState<'month' | 'range' | 'all'>('month'), [month, setMonth] = useState(today.slice(0, 7))
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`), [to, setTo] = useState(today), [availabilityDate, setAvailabilityDate] = useState(today)
  const [team, setTeam] = useState('all'), [personFilter, setPersonFilter] = useState('all'), [statusFilter, setStatusFilter] = useState('all')
  const [personId, setPersonId] = useState<string | null>(null), [leaveId, setLeaveId] = useState<string | null>(null)
  const [attendanceForm, setAttendanceForm] = useState<string | null>(null), [leaveForm, setLeaveForm] = useState<string | null>(null)
  const [decision, setDecision] = useState<{ id: string; status: 'Approved' | 'Rejected' | 'Cancelled' } | null>(null)
  useEffect(() => persistStaffState(state), [state])
  const canManage = access.can('staff', 'manage'), canApprove = access.can('staff', 'approve')
  function commit(next: StaffState) { stateRef.current = next; setState(next) }
  const branchName = (id: string) => admin.state.branches.find(branch => branch.id === id)?.name ?? id
  const personFor = (id: string) => people.find(person => person.id === id)
  const branchPeople = people.filter(person => (admin.branchId === 'all' || person.branchId === admin.branchId) && matchesSearch(crm.search, person.id, person.name, person.phone, person.email, person.role, branchName(person.branchId)))
  const filteredPeople = branchPeople.filter(person => (team === 'all' || (team === 'riders' ? person.isRider : !person.isRider)) && (personFilter === 'all' || person.id === personFilter))
  const visibleIds = new Set(filteredPeople.map(person => person.id)), period = scope === 'month' ? monthRange(month) : { from, to }
  const rangeError = scope === 'range' && (!validDay(from) || !validDay(to) || from > to || daysBetween(from, to) > 366) ? 'Choose a valid date range of up to 366 days.' : ''
  const overlaps = (start: string, end: string) => !rangeError && (scope === 'all' || (start <= period.to && end >= period.from))
  const onLeave = (id: string, date = availabilityDate) => approvedLeave(state.leaves, id, date)
  const routesFor = (id: string) => admin.state.deliveries.filter(route => route.agentId === id && route.date === availabilityDate && ['Scheduled', 'On route'].includes(route.status))
  function availability(person: StaffPerson) {
    if (!person.active) return 'Inactive'
    if (onLeave(person.id)) return 'On approved leave'
    if (!person.isRider) return 'Active'
    if (person.offDuty) return 'Off duty'
    if (closureReason(availabilityDate)) return 'Branch closed'
    if (routesFor(person.id).length >= person.capacity) return 'At capacity'
    return 'Available'
  }
  const shownStaff = filteredPeople.filter(person => statusFilter === 'all' || availability(person) === statusFilter)
  const attendanceRows: AttendanceRow[] = state.attendance.filter(row => visibleIds.has(row.staffId) && overlaps(row.date, row.date)).map(row => approvedLeave(state.leaves, row.staffId, row.date) ? { ...row, status: 'Leave' as const, clockIn: '', clockOut: '' } : row)
  for (const leave of state.leaves.filter(row => row.status === 'Approved' && visibleIds.has(row.staffId) && overlaps(row.from, row.to))) {
    for (let date = leave.from; date <= leave.to && date <= today; date = shiftDay(date, 1)) {
      if (overlaps(date, date) && !attendanceRows.some(row => row.staffId === leave.staffId && row.date === date)) attendanceRows.push({ id: `LEAVE-${leave.id}-${date}`, staffId: leave.staffId, date, status: 'Leave', clockIn: '', clockOut: '' })
    }
  }
  for (const person of filteredPeople.filter(row => row.active)) {
    if (overlaps(today, today) && !attendanceRows.some(row => row.staffId === person.id && row.date === today)) attendanceRows.push({ id: `UNMARKED-${person.id}-${today}`, staffId: person.id, date: today, status: approvedLeave(state.leaves, person.id, today) ? 'Leave' : 'Not marked', clockIn: '', clockOut: '' })
  }
  attendanceRows.sort((a, b) => b.date.localeCompare(a.date) || (personFor(a.staffId)?.name ?? '').localeCompare(personFor(b.staffId)?.name ?? ''))
  const allLeaves = state.leaves.filter(row => visibleIds.has(row.staffId) && overlaps(row.from, row.to)).sort((a, b) => b.from.localeCompare(a.from))
  const requests = allLeaves.filter(row => row.status === 'Pending' || (row.status === 'Approved' && row.to >= today))
  const history = allLeaves.filter(row => row.status === 'Rejected' || row.status === 'Cancelled' || (row.status === 'Approved' && row.to < today))
  const shownAttendance = attendanceRows.filter(row => statusFilter === 'all' || row.status === statusFilter)
  const shownLeaves = (tab === 'history' ? history : requests).filter(row => statusFilter === 'all' || row.status === statusFilter)
  const selectedPerson = personFor(personId ?? ''), selectedLeave = state.leaves.find(row => row.id === leaveId), decisionLeave = state.leaves.find(row => row.id === decision?.id)
  const pendingCount = state.leaves.filter(row => branchPeople.some(person => person.id === row.staffId) && row.status === 'Pending').length
  const riderCount = branchPeople.filter(person => person.isRider && availability(person) === 'Available').length
  function selectTab(next: Tab) { setTab(next); setStatusFilter('all'); if (next === 'history') setScope('all') }
  function saveAttendance(input: Omit<Attendance, 'id'>) {
    const person = personFor(input.staffId), snapshot = stateRef.current
    if (!canManage || !person?.active) return 'Choose an active person in your assigned branch.'
    if (!validDay(input.date) || input.date > today) return 'Attendance can only be recorded for today or a past date.'
    if (approvedLeave(snapshot.leaves, person.id, input.date) && input.status !== 'Leave') return 'Approved leave covers this date. Cancel the approved leave before marking attendance.'
    if (input.status === 'Leave' && !approvedLeave(snapshot.leaves, person.id, input.date)) return 'An approved leave request is required before marking leave.'
    if (['Present', 'Half day'].includes(input.status) && (!/^\d{2}:\d{2}$/.test(input.clockIn) || !/^\d{2}:\d{2}$/.test(input.clockOut) || input.clockOut <= input.clockIn)) return 'Enter same-day clock-out after clock-in.'
    const previous = snapshot.attendance.find(row => row.staffId === person.id && row.date === input.date)
    const row: Attendance = { ...input, id: previous?.id ?? makeId('STAFF-AT'), clockIn: ['Present', 'Half day'].includes(input.status) ? input.clockIn : '', clockOut: ['Present', 'Half day'].includes(input.status) ? input.clockOut : '' }
    markManualAttendance(row.id)
    commit({ ...snapshot, attendance: [row, ...snapshot.attendance.filter(item => item.id !== row.id)] }); setTab('attendance'); setScope('range'); setFrom(row.date); setTo(row.date); setTeam('all'); setPersonFilter(person.id); setStatusFilter('all'); return null
  }
  function requestLeave(input: Omit<Leave, 'id' | 'status'>) {
    const person = personFor(input.staffId), snapshot = stateRef.current
    if (!canManage || !person?.active) return 'Choose an active person in your assigned branch.'
    if (!validDay(input.from) || !validDay(input.to) || input.to < input.from || daysBetween(input.from, input.to) > 31 || input.reason.trim().length < 3) return 'Choose up to 31 consecutive days and provide a reason.'
    if (snapshot.leaves.some(row => row.staffId === input.staffId && ['Pending', 'Approved'].includes(row.status) && row.from <= input.to && row.to >= input.from)) return 'A pending or approved leave request overlaps these dates.'
    const at = new Date().toISOString(), row: StaffLeave = { ...input, reason: input.reason.trim(), id: makeId('STAFF-LV'), status: 'Pending', submittedAt: at, events: [{ status: 'Pending', reason: input.reason.trim(), actor: admin.state.profileName, at }] }
    commit({ ...snapshot, leaves: [row, ...snapshot.leaves] }); setTab('requests'); setScope('all'); setTeam('all'); setPersonFilter(person.id); setStatusFilter('Pending'); return null
  }
  function decide(reason: string) {
    const snapshot = stateRef.current, row = snapshot.leaves.find(item => item.id === decision?.id)
    if (!canApprove || !row || !personFor(row.staffId) || !decision) return 'Your role cannot review this request.'
    if (reason.trim().length < 3) return 'Provide a decision reason of at least three characters.'
    if (decision.status === 'Cancelled' ? !['Pending', 'Approved'].includes(row.status) || row.to < today : row.status !== 'Pending') return 'This request is no longer eligible for that decision.'
    if (decision.status === 'Approved' && snapshot.attendance.some(item => item.staffId === row.staffId && item.date >= row.from && item.date <= row.to && ['Present', 'Half day'].includes(item.status))) return 'Present or half-day attendance is already recorded in this range. Review attendance before approving.'
    if (decision.status === 'Approved' && snapshot.leaves.some(item => item.id !== row.id && item.staffId === row.staffId && item.status === 'Approved' && item.from <= row.to && item.to >= row.from)) return 'Approved leave already covers these dates.'
    const status = decision.status, event = { status, reason: reason.trim(), actor: admin.state.profileName, at: new Date().toISOString() }
    commit({ ...snapshot, attendance: status === 'Cancelled' ? snapshot.attendance.filter(item => !(item.staffId === row.staffId && item.status === 'Leave' && item.date >= today && item.date >= row.from && item.date <= row.to)) : snapshot.attendance, leaves: snapshot.leaves.map(item => item.id === row.id ? { ...item, status, events: [...item.events, event] } : item) }); return null
  }
  const actions = (row: StaffLeave, includeView = true) => <div className="cs-row-actions">{includeView && <button type="button" className="cs-view" onClick={() => setLeaveId(row.id)}>View</button>}{canApprove && row.status === 'Pending' && <><button type="button" className="cs-approve" onClick={() => setDecision({ id: row.id, status: 'Approved' })}>Approve</button><button type="button" className="cs-reject" onClick={() => setDecision({ id: row.id, status: 'Rejected' })}>Reject</button></>}{canApprove && row.status === 'Approved' && row.to >= today && <button type="button" className="cs-view" onClick={() => setDecision({ id: row.id, status: 'Cancelled' })}>Cancel leave</button>}</div>
  const leaveColumns: StaffColumn<StaffLeave>[] = [
    { key: 'person', label: 'Staff member', render: row => <StaffIdentity person={personFor(row.staffId)} branch={branchName(personFor(row.staffId)?.branchId ?? '')} /> },
    { key: 'dates', label: 'Leave dates', render: row => <><strong>{displayDate(row.from, true)} – {displayDate(row.to, true)}</strong><small>{daysBetween(row.from, row.to)} days · {row.type}</small></> },
    { key: 'reason', label: 'Request reason', render: row => <span className="cs-reason">{row.reason}</span> },
    { key: 'status', label: 'Status', render: row => <StaffStatus status={row.status} /> },
    { key: 'decision', label: 'Decision reason', render: row => <span className="cs-reason">{row.events.filter(event => event.status !== 'Pending').at(-1)?.reason ?? 'Awaiting review'}</span> },
    { key: 'actions', label: 'Actions', render: actions },
  ]
  const tableKey = `${tab}-${scope}-${month}-${from}-${to}-${admin.branchId}-${team}-${personFilter}-${statusFilter}-${crm.search}`
  return <div className="crm-staff-page">
    <div className="cs-summary" aria-label="Staff overview">{[
      { label: 'Team members', value: branchPeople.length, icon: 'users' as IconName, action: () => { selectTab('staff'); setTeam('all'); setPersonFilter('all') }, note: 'Staff and riders' },
      { label: 'Present today', value: state.attendance.filter(row => branchPeople.some(person => person.id === row.staffId) && row.date === today && ['Present', 'Half day'].includes(row.status) && !approvedLeave(state.leaves, row.staffId, today)).length, icon: 'checkCircle' as IconName, action: () => { selectTab('attendance'); setTeam('all'); setPersonFilter('all'); setScope('range'); setFrom(today); setTo(today) }, note: displayDate(today, true) },
      { label: 'Pending requests', value: pendingCount, icon: 'clock' as IconName, action: () => { selectTab('requests'); setTeam('all'); setPersonFilter('all'); setScope('all'); setStatusFilter('Pending') }, note: 'Awaiting decision' },
      { label: 'Riders available', value: riderCount, icon: 'truck' as IconName, action: () => { selectTab('staff'); setTeam('riders'); setPersonFilter('all'); setStatusFilter('Available') }, note: displayDate(availabilityDate, true) },
    ].map(item => <button type="button" className="cs-metric" key={item.label} onClick={item.action}><span><span>{item.label}</span><Icon name={item.icon} size={18} /></span><strong>{item.value}</strong><small>{item.note}</small></button>)}</div>
    <section className="cs-workspace" aria-label="Branch staff management">
      <header className="cs-heading"><div><h2>Branch team</h2><p>People, attendance and leave in one place</p></div><div className="cs-heading-actions"><BranchCalendar />{canManage && <><button type="button" className="crm-button crm-button-light" onClick={() => setAttendanceForm(`${personFilter === 'all' ? '' : personFilter}|${scope === 'all' || !validDay(period.to) || period.to > today ? today : period.to}`)}>Mark attendance</button><button type="button" className="crm-button crm-button-blue" onClick={() => setLeaveForm('')}>Request leave</button></>}</div></header>
      <div className="cs-tabs" role="group" aria-label="Staff sections">{tabs.map(item => <button type="button" key={item.key} aria-pressed={tab === item.key} onClick={() => selectTab(item.key)}>{item.label}{item.key === 'requests' && pendingCount > 0 && <span>{pendingCount}</span>}</button>)}</div>
      <div className="cs-filters"><label>Team<select value={team} onChange={event => { setTeam(event.target.value); setPersonFilter('all') }}><option value="all">All staff & riders</option><option value="staff">Branch staff</option><option value="riders">Riders</option></select></label><label>Person<select value={personFilter} onChange={event => setPersonFilter(event.target.value)}><option value="all">Everyone</option>{branchPeople.filter(person => team === 'all' || (team === 'riders' ? person.isRider : !person.isRider)).map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
        {tab === 'staff' ? <><label>Availability on<input type="date" required value={availabilityDate} onChange={event => { if (validDay(event.target.value)) setAvailabilityDate(event.target.value) }} /></label><label>Availability<select value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="all">All statuses</option>{['Available', 'On approved leave', 'Off duty', 'At capacity', 'Branch closed', 'Active', 'Inactive'].map(value => <option key={value}>{value}</option>)}</select></label></> : <><label>Period<select value={scope} onChange={event => setScope(event.target.value as typeof scope)}><option value="month">Month</option><option value="range">Date range</option><option value="all">All dates</option></select></label>{scope === 'month' && <label>Month<input type="month" required value={month} onChange={event => { if (/^\d{4}-(0[1-9]|1[0-2])$/.test(event.target.value)) setMonth(event.target.value) }} /></label>}{scope === 'range' && <><label>From<input type="date" required value={from} onChange={event => setFrom(event.target.value)} /></label><label>To<input type="date" required min={from} value={to} onChange={event => setTo(event.target.value)} /></label></>}
        <label>Status<select value={statusFilter} onChange={event => setStatusFilter(event.target.value)}><option value="all">All statuses</option>{(tab === 'attendance' ? ['Present', 'Absent', 'Half day', 'Leave', 'Not marked'] : tab === 'requests' ? ['Pending', 'Approved'] : ['Approved', 'Rejected', 'Cancelled']).map(status => <option key={status}>{status}</option>)}</select></label></>}
        <button type="button" className="cs-reset" onClick={() => { setTeam('all'); setPersonFilter('all'); setStatusFilter('all'); setScope(tab === 'history' ? 'all' : 'month'); setMonth(today.slice(0, 7)); setFrom(`${today.slice(0, 7)}-01`); setTo(today); setAvailabilityDate(today); crm.setSearch('') }}>Reset</button>
      </div>
      {rangeError && <p className="cs-error" role="alert">{rangeError}</p>}
      <div className="cs-caption"><span>{tab === 'staff' ? 'Availability reflects approved leave on the selected day.' : rangeError ? 'Invalid date range' : scope === 'all' ? 'All dates' : `Leave dates / attendance: ${displayDate(period.from, true)} – ${displayDate(period.to, true)}`}</span>{!canManage && <span>View only</span>}</div>
      {tab === 'staff' ? <StaffTable key={tableKey} rows={shownStaff} label="Branch staff list" columns={[
        { key: 'name', label: 'Staff member', render: person => <StaffIdentity person={person} branch={branchName(person.branchId)} /> },
        { key: 'role', label: 'Role', render: person => person.role },
        { key: 'contact', label: 'Contact', render: person => <a href={`tel:${person.phone}`}>{person.phone}</a> },
        { key: 'availability', label: 'Availability', render: person => <><StaffStatus status={availability(person)} />{person.isRider && <small>{routesFor(person.id).length} / {person.capacity} routes{onLeave(person.id) && routesFor(person.id).length > 0 ? ' · assignments need review' : ''}</small>}{onLeave(person.id) && <small>Until {displayDate(onLeave(person.id)!.to, true)}{person.isRider && routesFor(person.id).length > 0 && <Link className="crm-text-button" to={`/crm/delivery?rider=${encodeURIComponent(person.id)}&from=${onLeave(person.id)!.from}&to=${onLeave(person.id)!.to}`}>Review assignments</Link>}</small>}</> },
        { key: 'actions', label: 'Details', render: person => <button type="button" className="cs-view" onClick={() => setPersonId(person.id)}>View profile</button> },
      ]} /> : tab === 'attendance' ? <StaffTable key={tableKey} rows={shownAttendance} label="Staff attendance register" columns={[
        { key: 'name', label: 'Staff member', render: row => <StaffIdentity person={personFor(row.staffId)} branch={branchName(personFor(row.staffId)?.branchId ?? '')} /> },
        { key: 'date', label: 'Date', render: row => displayDate(row.date) }, { key: 'status', label: 'Attendance', render: row => <StaffStatus status={row.status} /> },
        { key: 'in', label: 'Clock in', render: row => row.clockIn || '—' }, { key: 'out', label: 'Clock out', render: row => row.clockOut || '—' },
        { key: 'evidence', label: 'Evidence', render: row => <AttendanceEvidence row={row} /> },
        { key: 'actions', label: 'Action', render: row => canManage && personFor(row.staffId)?.active ? <button type="button" className="cs-view" onClick={() => setAttendanceForm(`${row.staffId}|${row.date}`)}>Update</button> : 'View only' },
      ]} /> : <StaffTable key={tableKey} rows={shownLeaves} columns={leaveColumns} label={tab === 'history' ? 'Previous leave history' : 'Leave requests'} />}
    </section>
    {selectedPerson && <Dialog title={selectedPerson.name} className="crm-record-popup cs-dialog" onClose={() => setPersonId(null)}><div className="cs-profile"><div className="cs-profile-heading"><div><strong>{selectedPerson.role}</strong><p>{branchName(selectedPerson.branchId)} · {selectedPerson.id}</p></div><StaffStatus status={availability(selectedPerson)} /></div><dl className="cs-details"><div><dt>Phone</dt><dd><a href={`tel:${selectedPerson.phone}`}>{selectedPerson.phone}</a></dd></div><div><dt>Availability date</dt><dd>{displayDate(availabilityDate)}</dd></div>{selectedPerson.email && <div><dt>Email</dt><dd>{selectedPerson.email}</dd></div>}{onLeave(selectedPerson.id) && <div><dt>Approved leave</dt><dd>{displayDate(onLeave(selectedPerson.id)!.from)} – {displayDate(onLeave(selectedPerson.id)!.to)}</dd></div>}</dl>{canManage && selectedPerson.active && <div className="cs-heading-actions"><button type="button" className="crm-button crm-button-light" onClick={() => setAttendanceForm(selectedPerson.id)}>Mark attendance</button><button type="button" className="crm-button crm-button-blue" onClick={() => setLeaveForm(selectedPerson.id)}>Request leave</button></div>}</div><div className="cs-profile"><StaffEvidence person={selectedPerson} date={availabilityDate} />{selectedPerson.isRider && onLeave(selectedPerson.id) && routesFor(selectedPerson.id).length > 0 && <Link className="crm-text-button" to={`/crm/delivery?rider=${encodeURIComponent(selectedPerson.id)}&from=${onLeave(selectedPerson.id)!.from}&to=${onLeave(selectedPerson.id)!.to}`} onClick={() => setPersonId(null)}>Review conflicting assignments</Link>}</div><h3 className="cs-dialog-section">Previous & upcoming leave</h3><StaffTable rows={state.leaves.filter(row => row.staffId === selectedPerson.id).sort((a, b) => b.from.localeCompare(a.from))} columns={leaveColumns.filter(column => column.key !== 'person')} label="Person leave history" /></Dialog>}
    {selectedLeave && <Dialog title="Leave request details" className="cs-dialog" onClose={() => setLeaveId(null)}><div className="cs-profile"><StaffIdentity person={personFor(selectedLeave.staffId)} branch={branchName(personFor(selectedLeave.staffId)?.branchId ?? '')} /><dl className="cs-details"><div><dt>Leave dates</dt><dd>{displayDate(selectedLeave.from)} – {displayDate(selectedLeave.to)}</dd></div><div><dt>Duration / type</dt><dd>{daysBetween(selectedLeave.from, selectedLeave.to)} days · {selectedLeave.type}</dd></div><div><dt>Request reason</dt><dd>{selectedLeave.reason}</dd></div><div><dt>Status</dt><dd><StaffStatus status={selectedLeave.status} /></dd></div></dl>{selectedLeave.status === 'Approved' && admin.state.deliveries.some(route => route.agentId === selectedLeave.staffId && ['Scheduled', 'On route'].includes(route.status) && route.date >= selectedLeave.from && route.date <= selectedLeave.to) && <Link className="crm-text-button" to={`/crm/delivery?rider=${encodeURIComponent(selectedLeave.staffId)}&from=${selectedLeave.from}&to=${selectedLeave.to}`} onClick={() => setLeaveId(null)}>Review conflicting assignments</Link>}<h3>Decision history</h3><ol className="cs-audit">{selectedLeave.events.map((event, index) => <li key={`${event.at}-${index}`}><StaffStatus status={event.status} /><p>{event.reason}</p><small>{event.actor} · {displayDate(event.at)}</small></li>)}</ol>{actions(selectedLeave, false)}</div></Dialog>}
    {attendanceForm !== null && <AttendanceDialog people={branchPeople.filter(person => person.active)} initial={attendanceForm} attendance={state.attendance} leaves={state.leaves} onClose={() => setAttendanceForm(null)} onSave={saveAttendance} />}
    {leaveForm !== null && <LeaveRequestDialog people={branchPeople.filter(person => person.active)} initial={leaveForm} onClose={() => setLeaveForm(null)} onSave={requestLeave} />}
    {decision && decisionLeave && <DecisionDialog leave={decisionLeave} status={decision.status} person={personFor(decisionLeave.staffId)} conflicts={admin.state.deliveries.filter(route => route.agentId === decisionLeave.staffId && ['Scheduled', 'On route'].includes(route.status) && route.date >= decisionLeave.from && route.date <= decisionLeave.to).length} onClose={() => setDecision(null)} onSave={decide} />}
  </div>
}

type StaffColumn<T> = { key: string; label: string; render: (row: T) => ReactNode }
function StaffTable<T extends { id: string }>({ rows, columns, label }: { rows: T[]; columns: StaffColumn<T>[]; label: string }) {
  const [requested, setPage] = useState(1), size = 5, pages = Math.max(1, Math.ceil(rows.length / size)), page = Math.min(requested, pages)
  if (!rows.length) return <div className="cs-empty"><Icon name="users" size={26} /><strong>No matching records</strong><span>Try another person, status or date range.</span></div>
  return <><div className="cs-table-wrap"><table className="cs-table"><caption className="sr-only">{label}</caption><thead><tr>{columns.map(column => <th key={column.key} scope="col">{column.label}</th>)}</tr></thead><tbody>{rows.slice((page - 1) * size, page * size).map(row => <tr key={row.id}>{columns.map(column => <td key={column.key} data-label={column.label}>{column.render(row)}</td>)}</tr>)}</tbody></table></div><footer className="cs-pagination"><span aria-live="polite">{(page - 1) * size + 1}–{Math.min(page * size, rows.length)} of {rows.length}</span><div><button type="button" disabled={page === 1} aria-label={`Previous page of ${label}`} onClick={() => setPage(page - 1)}>‹</button><span>{page} / {pages}</span><button type="button" disabled={page === pages} aria-label={`Next page of ${label}`} onClick={() => setPage(page + 1)}>›</button></div></footer></>
}
function StaffIdentity({ person, branch }: { person: StaffPerson | undefined; branch: string }) { return <span className="cs-identity"><strong>{person?.name ?? 'Staff member'}</strong><small>{person?.isRider ? 'Rider' : person?.id} · {branch}</small></span> }
function StaffStatus({ status }: { status: string }) { const tone = ['Approved', 'Present', 'Available', 'Active'].includes(status) ? 'green' : ['Rejected', 'Absent', 'Inactive', 'Off duty'].includes(status) ? 'red' : ['Pending', 'On approved leave', 'Leave', 'Half day', 'At capacity'].includes(status) ? 'amber' : 'neutral'; return <span className={`cs-status is-${tone}`}>{status}</span> }

function AttendanceDialog({ people, initial, attendance, leaves, onClose, onSave }: { people: StaffPerson[]; initial: string; attendance: Attendance[]; leaves: StaffLeave[]; onClose: () => void; onSave: (input: Omit<Attendance, 'id'>) => string | null }) {
  const [requestedId, initialDate] = initial.split('|'), initialId = requestedId || people[0]?.id || '', initialDay = initialDate ?? dayKey(), initialRow = attendance.find(row => row.staffId === initialId && row.date === initialDay)
  const [id, setId] = useState(initialId || people[0]?.id || ''), [date, setDate] = useState(initialDay), [status, setStatus] = useState<Attendance['status']>(approvedLeave(leaves, initialId ?? '', initialDay) ? 'Leave' : initialRow?.status ?? 'Present'), [clockIn, setClockIn] = useState(initialRow?.clockIn || '09:00'), [clockOut, setClockOut] = useState(initialRow?.clockOut || '18:00'), [error, setError] = useState('')
  function select(person: string, day: string) { setId(person); setDate(day); const row = attendance.find(item => item.staffId === person && item.date === day); setStatus(approvedLeave(leaves, person, day) ? 'Leave' : row?.status ?? 'Present'); setClockIn(row?.clockIn || '09:00'); setClockOut(row?.clockOut || '18:00'); setError('') }
  function submit(event: FormEvent) { event.preventDefault(); const result = onSave({ staffId: id, date, status, clockIn, clockOut }); if (result) setError(result); else onClose() }
  return <Dialog title="Record attendance" className="cs-dialog" onClose={onClose}><form className="crm-form" onSubmit={submit}><label>Staff member<select required value={id} onChange={event => select(event.target.value, date)}><option value="">Choose staff or rider</option>{people.map(person => <option key={person.id} value={person.id}>{person.name} · {person.role}</option>)}</select></label><div className="crm-form-grid"><label>Date<input type="date" required max={dayKey()} value={date} onChange={event => select(id, event.target.value)} /></label><label>Attendance<select value={status} onChange={event => setStatus(event.target.value as Attendance['status'])}>{['Present', 'Absent', 'Half day', 'Leave'].map(value => <option key={value}>{value}</option>)}</select></label></div>{['Present', 'Half day'].includes(status) && <div className="crm-form-grid"><label>Clock in<input type="time" required value={clockIn} onChange={event => setClockIn(event.target.value)} /></label><label>Clock out<input type="time" required min={clockIn} value={clockOut} onChange={event => setClockOut(event.target.value)} /></label></div>}{approvedLeave(leaves, id, date) && <p>Approved leave covers this date.</p>}{error && <p className="cs-error" role="alert">{error}</p>}<FormActions onClose={onClose} label="Save attendance" disabled={!people.length} /></form></Dialog>
}
function LeaveRequestDialog({ people, initial, onClose, onSave }: { people: StaffPerson[]; initial: string; onClose: () => void; onSave: (input: Omit<Leave, 'id' | 'status'>) => string | null }) {
  const [id, setId] = useState(initial || people[0]?.id || ''), [from, setFrom] = useState(dayKey()), [to, setTo] = useState(dayKey()), [type, setType] = useState<Leave['type']>('Paid'), [reason, setReason] = useState(''), [error, setError] = useState('')
  function submit(event: FormEvent) { event.preventDefault(); const result = onSave({ staffId: id, from, to, type, reason }); if (result) setError(result); else onClose() }
  return <Dialog title="Request staff leave" className="cs-dialog" onClose={onClose}><form className="crm-form" onSubmit={submit}><label>Staff member<select required value={id} onChange={event => setId(event.target.value)}><option value="">Choose staff or rider</option>{people.map(person => <option key={person.id} value={person.id}>{person.name} · {person.role}</option>)}</select></label><div className="crm-form-grid"><label>From<input type="date" required value={from} onChange={event => { setFrom(event.target.value); if (event.target.value > to) setTo(event.target.value) }} /></label><label>To<input type="date" required min={from} max={validDay(from) ? shiftDay(from, 30) : undefined} value={to} onChange={event => setTo(event.target.value)} /></label></div><label>Leave type<select value={type} onChange={event => setType(event.target.value as Leave['type'])}><option>Paid</option><option>Unpaid</option></select></label><label>Request reason<textarea required minLength={3} maxLength={500} value={reason} onChange={event => setReason(event.target.value)} /></label><p>Rider availability changes after approval, for the approved dates only.</p>{error && <p className="cs-error" role="alert">{error}</p>}<FormActions onClose={onClose} label="Submit request" disabled={!people.length} /></form></Dialog>
}
function DecisionDialog({ leave, status, person, conflicts, onClose, onSave }: { leave: StaffLeave; status: 'Approved' | 'Rejected' | 'Cancelled'; person: StaffPerson | undefined; conflicts: number; onClose: () => void; onSave: (reason: string) => string | null }) {
  const [reason, setReason] = useState(''), [error, setError] = useState('')
  function submit(event: FormEvent) { event.preventDefault(); const result = onSave(reason); if (result) setError(result); else onClose() }
  return <Dialog title={status === 'Approved' ? 'Approve leave' : status === 'Rejected' ? 'Reject leave' : 'Cancel approved leave'} className="cs-dialog" onClose={onClose}><form className="crm-form" onSubmit={submit}><div className="cs-decision-summary"><strong>{person?.name}</strong><span>{displayDate(leave.from)} – {displayDate(leave.to)} · {leave.type}</span><p>{leave.reason}</p></div>{person?.isRider && status === 'Approved' && <p>{conflicts ? `${conflicts} existing routes need branch review. Approving leave does not reassign routes.` : 'This rider will show as unavailable during the approved leave.'}</p>}<label>{status === 'Approved' ? 'Approval reason' : status === 'Rejected' ? 'Rejection reason' : 'Cancellation reason'}<textarea required minLength={3} maxLength={500} autoFocus value={reason} onChange={event => setReason(event.target.value)} /></label>{error && <p className="cs-error" role="alert">{error}</p>}<FormActions onClose={onClose} label={status === 'Approved' ? 'Approve leave' : status === 'Rejected' ? 'Reject leave' : 'Cancel leave'} /></form></Dialog>
}
function FormActions({ onClose, label, disabled = false }: { onClose: () => void; label: string; disabled?: boolean }) { return <div className="crm-dialog-actions"><button type="button" className="crm-button crm-button-light" onClick={onClose}>Close</button><button type="submit" className="crm-button crm-button-blue" disabled={disabled}>{label}</button></div> }
