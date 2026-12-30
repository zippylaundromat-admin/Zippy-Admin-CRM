import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { PageHeading } from '@/components/admin/Primitives'
import { StaffOperations, type StaffOperationsSection } from '../components/StaffOperations'
import { AdminLeaveManagement } from '../components/AdminLeaveManagement'
import { StaffSalaryPage as StaffSalaryManagementPage } from './StaffSalaryPage'
import './staff-hub.css'

const headings = {
  attendance: { title: 'Attendance', description: 'View daily attendance, clock times and source details.' },
  leave: { title: 'Leave Management', description: 'Review time-off requests and record decisions.' },
  payroll: { title: 'Salary', description: 'Review salary snapshots and record payouts.' },
}

function StaffOperationsPage({ section }: { section: StaffOperationsSection }) {
  return <div className={`staff-workspace staff-list-page${section === 'leave' ? ' staff-leave-page' : ''}`}>
    <AdminBackButton to="/staff">Back to Staff Management</AdminBackButton>
    <PageHeading eyebrow="STAFF MANAGEMENT" {...headings[section]} />
    {section === 'leave' ? <AdminLeaveManagement /> : <StaffOperations key={section} section={section} />}
  </div>
}

export const StaffAttendancePage = () => <StaffOperationsPage section="attendance" />
export const StaffLeavePage = () => <StaffOperationsPage section="leave" />
export const StaffSalaryPage = StaffSalaryManagementPage
