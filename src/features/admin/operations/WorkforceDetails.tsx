import { useState } from 'react'
import { Dialog } from '@/components/admin/AdminDialog'
import { DetailList, StatusBadge } from '@/components/admin/Primitives'
import { useAdmin } from '../context/AdminContext'
import { useManagement } from '@/features/management/context/ManagementContext'
import { text, type Attendance } from '@/features/management/types'
import { SettingInput } from './OperationalSettings'
import type { Values } from './store'
import './operations.css'

export const payrollDefaults: Values = { incentives: 0, attendanceBonus: 0, pf: 0, advanceEmi: 0, deliveredOrders: 0 }
export function PayrollComponents({ value, onChange }: { value: Values; onChange: (value: Values) => void }) {
  return <div className="aop-inset"><h3>Partner salary components</h3><div className="aop-grid">{[
    ['incentives', 'Order incentives · INR'], ['attendanceBonus', 'Attendance bonus · INR'], ['pf', 'PF deduction · INR'], ['advanceEmi', 'Advance instalment · INR'], ['deliveredOrders', 'Delivered orders'],
  ].map(([key, label]) => <SettingInput key={key!} field={{ key: key!, label: label!, type: 'number', min: 0, max: 1000000, step: key === 'deliveredOrders' ? 1 : 0.01, required: true }} value={value[key!]} onChange={next => onChange({ ...value, [key!]: next })} />)}</div></div>
}
export function AttendanceEvidence({ row }: { row: Attendance }) {
  const admin = useAdmin(), management = useManagement(), [open, setOpen] = useState(false)
  const person = management.state.records.staff.find(person => person.id === row.staffId)
  const branch = admin.state.branches.find(branch => branch.id === (person ? text(person, 'branchId') : ''))
  const sample = /^AT-\d$/.test(row.id) && !!row.clockIn, confirmed = row.id !== 'AT-1'
  return <><button type="button" className="admin-text-button" onClick={() => setOpen(true)}>{sample ? 'GPS details' : 'View source'}</button>{open && <Dialog title="Attendance evidence" onClose={() => setOpen(false)} className="admin-dialog"><div className="admin-dialog-body"><DetailList items={[
    ['Staff', person ? text(person, 'name') : row.staffId], ['Branch', branch?.name ?? 'Not recorded'], ['Date', row.date], ['Punch in / out · IST', `${row.clockIn || '—'} / ${row.clockOut || '—'}`], ['Source', sample ? 'Partner GPS · static sample' : 'Manual branch attendance'], ['Confirmation', <StatusBadge key="status" status={sample ? confirmed ? 'Confirmed' : 'Local only' : 'Manual record'} />],
    ['Punch-in coordinates', sample ? '12.971600, 77.594600' : 'Not captured'], ['Punch-in accuracy', sample ? '12 m · sample' : 'Not captured'], ['Punch-out coordinates', sample && row.clockOut ? '12.971680, 77.594650' : 'Not captured'], ['Punch-out accuracy', sample && row.clockOut ? '9 m · sample' : 'Not captured'], ['Request reference', sample ? `GPS-${row.id}-${row.date}` : row.id],
  ]} /><p className="aop-note">GPS coordinates and confirmation are static examples. Manual entries do not contain device location evidence.</p></div></Dialog>}</>
}
