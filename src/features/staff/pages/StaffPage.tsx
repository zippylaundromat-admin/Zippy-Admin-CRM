import { Link } from 'react-router-dom'
import { PageHeading } from '@/components/admin/Primitives'
import { Icon, type IconName } from '@/components/ui/Icon'
import './staff-hub.css'

const sections: { path: string; label: string; description: string; icon: IconName }[] = [
  { path: 'all', label: 'All Staff', description: 'CRM members, riders and branch staff', icon: 'users' },
  { path: 'riders', label: 'Riders', description: 'Rider directory and invitations', icon: 'truck' },
  { path: 'attendance', label: 'Attendance', description: 'Daily records and clock times', icon: 'calendar' },
  { path: 'leave', label: 'Leave Management', description: 'Requests and approvals', icon: 'list' },
  { path: 'leave-policy', label: 'Leave Policy & Holidays', description: 'Yearly rider limits and holidays', icon: 'calendar' },
  { path: 'salary', label: 'Salary', description: 'Salary snapshots and payouts', icon: 'coins' },
]

export function StaffPage() {
  return <div className="staff-workspace staff-hub staff-list-page">
    <div className="staff-hub-header">
      <PageHeading eyebrow="BUSINESS" title="Staff Management" description="Manage your branch teams and workforce records." />
    </div>
    <nav className="staff-hub-grid" aria-label="Staff Management sections">
      {sections.map(section => (
        <Link key={section.path} className="staff-hub-card" data-section={section.path} to={`/staff/${section.path}`}>
          <span className="staff-hub-icon"><Icon name={section.icon} size={22} /></span>
          <span className="staff-hub-copy"><strong>{section.label}</strong><small>{section.description}</small></span>
          <span className="staff-hub-arrow"><Icon name="chevron" size={16} /></span>
        </Link>
      ))}
    </nav>
  </div>
}
