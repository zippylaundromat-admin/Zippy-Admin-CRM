import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { AdminSkeleton, PageHeading, Panel, StatusBadge } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { money } from '@/utils/date'
import { useSalaryWorkspace, rupees, type SalaryRider } from '../data/salaryRepository'
import { SalaryEditor } from './SalaryEditor'
import './staff-hub.css'

export function StaffSalaryPage() {
  const [creating, setCreating] = useState(false)
  const admin = useAdmin()
  const { riders, statements, loading, error, reload } = useSalaryWorkspace()
  const rows = riders.map(rider => {
    const salaryRecord = statements.find(row => row.staff_id === rider.profile_id)
    return { ...rider, ...(salaryRecord ? { salaryRecord } : {}) }
  })
  const columns: Column<SalaryRider & { salaryRecord?: typeof statements[number] }>[] = [
    { key: 'name', label: 'Name', render: row => <strong>{row.name}</strong> },
    { key: 'branch', label: 'Branch', render: row => admin.state.branches.find(branch => branch.id === row.branch_id)?.name ?? '—' },
    { key: 'salary', label: 'Salary', render: row => row.salaryRecord ? money(rupees(row.salaryRecord.net_pay_paise)) : row.salary == null ? '—' : money(row.salary) },
    { key: 'status', label: 'Status', render: row => <StatusBadge status={row.salaryRecord ? row.salaryRecord.status[0]!.toUpperCase() + row.salaryRecord.status.slice(1) : 'Not created'} /> },
    { key: 'view', label: 'Details', render: row => row.salaryRecord && <Link className="staff-table-action" to={`/staff/payroll/${row.salaryRecord.id}`}>View</Link> },
  ]
  return <div className="staff-workspace staff-salary-directory">
    <AdminBackButton to="/staff">Back to Staff Management</AdminBackButton>
    <PageHeading eyebrow="STAFF MANAGEMENT" title="Salary" description="" actions={<Button disabled={loading || !!error || riders.length === 0} onClick={() => setCreating(true)}>Create Salary</Button>} />
    <Panel title="Rider salaries">{loading ? <AdminSkeleton variant="table" rows={5} /> : error ? <p role="alert">{error}</p> : <DataTable rows={rows} columns={columns} label="Rider salaries" pageSize={20} />}</Panel>
    {creating && <SalaryEditor riders={riders} onSaved={() => { setCreating(false); void reload() }} onClose={() => setCreating(false)} />}
  </div>
}
