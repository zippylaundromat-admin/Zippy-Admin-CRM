import { useState } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useManagement } from '@/features/management/context/ManagementContext'
import type { Attendance } from '@/features/management/types'
import { text } from '@/features/management/types'
import { dayKey, displayDate, money, shiftDay } from '@/utils/date'
import { Dialog } from '../components/CrmDialog'
import { CrmBadge } from '../components/CrmPrimitives'
import { isManualAttendance, type StaffPerson } from '../staff/pages/staffData'
import { closureReason } from './store'
import './branch-workflows.css'

export function BranchCalendar() {
  const admin = useAdmin(), [open, setOpen] = useState(false)
  return <><button type="button" className="crm-text-button" onClick={() => setOpen(true)}>Shifts & holidays</button>{open && <Dialog title="Branch operating calendar" className="crm-branch-popup" onClose={() => setOpen(false)}><div className="crm-form"><p className="crm-branch-note">{admin.state.branches.find(branch => branch.id === admin.branchId)?.name ?? 'Assigned branches'} · read only</p><div className="crm-branch-totals"><div><span>Staff / rider shift</span><strong>09:00–19:00</strong></div><div><span>Weekly off</span><strong>Sunday</strong></div><div><span>Upcoming holiday</span><strong>25 December</strong></div></div><div className="crm-branch-lines"><table><thead><tr><th>Date</th><th>Branch availability</th></tr></thead><tbody>{Array.from({ length: 7 }, (_, i) => shiftDay(dayKey(), i)).map(date => <tr key={date}><td>{displayDate(date)}</td><td>{closureReason(date) || 'Open · 09:00–19:00 IST'}</td></tr>)}</tbody></table></div></div></Dialog>}</>
}
export function StaffEvidence({ person, date }: { person: StaffPerson; date: string }) {
  const admin = useAdmin(), management = useManagement(), [open, setOpen] = useState(false), [tab, setTab] = useState('verification')
  const salary = management.state.payroll.find(row => row.staffId === person.id && row.month === date.slice(0, 7)), employee = management.state.records.staff.find(row => row.id === person.id)
  const base = salary?.base ?? (employee ? Number(employee['salary']) : 18000), sample = person.id.split('').reduce((sum, c) => sum + c.charCodeAt(0), 0) % 3
  const docs = ['Aadhaar', 'PAN', 'Driving License', 'Address proof', 'Electricity / Light Bill']
  return <><button type="button" className="crm-text-button" onClick={() => setOpen(true)}>KYC, salary & advances</button>{open && <Dialog title={`${person.name} · Staff records`} className="crm-branch-popup" onClose={() => setOpen(false)}><div className="crm-branch-tabs" role="group" aria-label="Staff records">{[['verification', 'KYC summary'], ['payroll', 'Salary & advances']].map(([key, label]) => <button type="button" key={key!} aria-pressed={tab === key} onClick={() => setTab(key!)}>{label}</button>)}</div><div className="crm-branch-readonly"><p className="crm-branch-note">{admin.state.branches.find(branch => branch.id === person.branchId)?.name} · static branch snapshot · Global Admin manages verification and payouts.</p>
    {tab === 'verification' ? <><dl><div><dt>Staff ID</dt><dd>{person.id}</dd></div><div><dt>Overall verification</dt><dd><CrmBadge status={sample === 0 ? 'Pending' : sample === 1 ? 'Approved' : 'Rejected'} /></dd></div></dl><div className="crm-branch-lines"><table><thead><tr><th>Document</th><th>Status</th></tr></thead><tbody>{docs.map((doc, i) => <tr key={doc}><td>{doc}</td><td><CrmBadge status={sample === 1 ? 'Approved' : sample === 2 && i === 3 ? 'Rejected' : 'Pending'} /></td></tr>)}</tbody></table></div>{sample === 2 && <p className="crm-branch-notice">Address proof needs a clearer resubmission. Verification decisions remain with Global Admin.</p>}</> : <><dl><div><dt>Salary month</dt><dd>{date.slice(0, 7)}</dd></div><div><dt>Base salary</dt><dd>{money(base)}</dd></div><div><dt>Net salary</dt><dd>{money(salary?.net ?? base)}</dd></div><div><dt>Payout status</dt><dd><CrmBadge status={salary?.status ?? 'Draft'} /></dd></div><div><dt>Paid at</dt><dd>{salary?.paidAt ? displayDate(salary.paidAt) : 'Not paid'}</dd></div><div><dt>Advance request</dt><dd>{sample === 0 ? 'Pending · ₹2,000' : sample === 1 ? 'Approved · ₹2,000' : 'No outstanding request'}</dd></div><div><dt>Advance remaining</dt><dd>{sample === 1 ? money(1000) : '—'}</dd></div><div><dt>Monthly instalment</dt><dd>{sample === 1 ? money(1000) : '—'}</dd></div></dl></>}
  </div></Dialog>}</>
}
export function AttendanceEvidence({ row }: { row: Omit<Attendance, 'status'> & { status: string } }) {
  const [open, setOpen] = useState(false), management = useManagement(), admin = useAdmin()
  const person = management.state.records.staff.find(person => person.id === row.staffId), rider = admin.state.agents.find(rider => rider.id === row.staffId)
  const sampleGps = !isManualAttendance(row.id) && !!row.clockIn && (/^AT-\d+$/.test(row.id) || row.id.startsWith('STAFF-AT-')), local = row.staffId.endsWith('2')
  return <><button type="button" className="cs-view" onClick={() => setOpen(true)}>View evidence</button>{open && <Dialog title="Attendance evidence" className="crm-branch-popup" onClose={() => setOpen(false)}><div className="crm-branch-readonly"><dl><div><dt>Person</dt><dd>{rider?.name ?? (person ? text(person, 'name') : row.staffId)}</dd></div><div><dt>Date</dt><dd>{displayDate(row.date)}</dd></div><div><dt>Source</dt><dd>{sampleGps ? 'Partner GPS · static sample' : row.clockIn ? 'Manual branch entry' : 'No punch recorded'}</dd></div><div><dt>Confirmation</dt><dd>{sampleGps ? local ? 'Local only · awaiting server' : 'Server confirmed · sample' : 'Not applicable'}</dd></div><div><dt>Punch in / out · IST</dt><dd>{row.clockIn || '—'} / {row.clockOut || '—'}</dd></div><div><dt>Attendance status</dt><dd>{row.status}</dd></div><div><dt>Punch-in location / accuracy</dt><dd>{sampleGps ? '12.971600, 77.594600 · 12 m' : 'Not captured'}</dd></div><div><dt>Punch-out location / accuracy</dt><dd>{sampleGps && row.clockOut ? '12.971680, 77.594650 · 9 m' : 'Not captured'}</dd></div></dl><p className="crm-branch-note">Read-only attendance evidence. Coordinates are static examples.</p></div></Dialog>}</>
}
