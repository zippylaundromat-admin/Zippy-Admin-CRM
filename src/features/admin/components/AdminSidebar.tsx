import { NavLink } from 'react-router-dom'
import { BrandLockup } from '@/components/ui/BrandLockup'
import { BrandMark } from '@/components/ui/BrandMark'
import { Icon, type IconName } from '@/components/ui/Icon'
const links: { label: string; to: string; icon: IconName; group: string }[] = [
  { label: 'Dashboard', to: '/dashboard', icon: 'grid', group: 'WORKSPACE' },
  { label: 'Orders', to: '/orders', icon: 'receipt', group: 'OPERATIONS' },
  { label: 'Billing', to: '/billing', icon: 'coins', group: 'OPERATIONS' },
  {
    label: 'Delivery operations',
    to: '/delivery',
    icon: 'truck',
    group: 'OPERATIONS',
  },
  { label: 'Payments', to: '/payments', icon: 'wallet', group: 'OPERATIONS' },
  {
    label: 'Customer wallets',
    to: '/wallet',
    icon: 'users',
    group: 'OPERATIONS',
  },
  { label: 'Service desk', to: '/service-desk', icon: 'help', group: 'OPERATIONS' },
  { label: 'Branches', to: '/branches', icon: 'building', group: 'MANAGEMENT' },
  { label: 'Customers', to: '/customers', icon: 'users', group: 'MANAGEMENT' },
  {
    label: 'Service & item catalogue',
    to: '/catalogue',
    icon: 'layers',
    group: 'MANAGEMENT',
  },
  { label: 'Staff & attendance', to: '/staff', icon: 'users', group: 'BUSINESS' },
  { label: 'Inventory', to: '/inventory', icon: 'layers', group: 'BUSINESS' },
  { label: 'Expenses', to: '/expenses', icon: 'wallet', group: 'BUSINESS' },
  { label: 'Offers', to: '/offers', icon: 'sparkle', group: 'BUSINESS' },
  { label: 'Franchise & royalty', to: '/franchise', icon: 'building', group: 'BUSINESS' },
  { label: 'Reports', to: '/reports', icon: 'chart', group: 'ADMINISTRATION' },
  { label: 'Staff Accounts', to: '/staff-accounts', icon: 'users', group: 'ADMINISTRATION' },
  { label: 'User permissions', to: '/permissions', icon: 'shield', group: 'ADMINISTRATION' },
  { label: 'Audit logs', to: '/audit-logs', icon: 'list', group: 'ADMINISTRATION' },
  { label: 'Settings', to: '/settings', icon: 'filter', group: 'ADMINISTRATION' },
]
export function AdminSidebar({
  collapsed = false,
  onNavigate,
  onHelp,
  onCollapse,
}: {
  collapsed?: boolean
  onNavigate?: () => void
  onHelp: () => void
  onCollapse?: () => void
}) {
  return (
    <div
      className={`admin-sidebar-inner ${collapsed ? 'sidebar-is-compact' : ''}`}
    >
      <NavLink
        to="/dashboard"
        className="admin-sidebar-brand"
        aria-label="Zippy Super Admin dashboard"
        onClick={onNavigate}
      >
        {collapsed ? <BrandMark /> : <BrandLockup />}
      </NavLink>
      {!collapsed && (
        <span className="admin-sidebar-edition">
          SUPER ADMIN <span>DEMO</span>
        </span>
      )}
      <nav className="admin-sidebar-nav" aria-label="Admin navigation">
        {links.map((link, index) => (
          <div key={link.to}>
            {(index === 0 || link.group !== links[index - 1]?.group) && (
              <p className="admin-sidebar-group">
                {collapsed ? <span aria-hidden="true">···</span> : link.group}
              </p>
            )}
            <NavLink
              to={link.to}
              end={link.to === '/dashboard'}
              onClick={onNavigate}
              title={collapsed ? link.label : undefined}
              aria-label={link.label}
              className={({ isActive }) =>
                `admin-nav-link ${isActive ? 'is-active' : ''}`
              }
            >
              <Icon name={link.icon} size={20} />
              {!collapsed && <span>{link.label}</span>}
            </NavLink>
          </div>
        ))}
      </nav>
      <div className="admin-sidebar-bottom">
        {!collapsed && (
          <div className="admin-sidebar-help">
            <span>
              <Icon name="sparkle" size={21} />
            </span>
            <strong>A little clarity goes a long way.</strong>
            <p>Everything you need for a well-run day.</p>
            <button type="button" onClick={onHelp}>
              Workspace guide
            </button>
          </div>
        )}
        <button
          type="button"
          className="admin-sidebar-utility"
          onClick={onHelp}
          title="Workspace help"
        >
          <Icon name="help" size={19} />
          {!collapsed && <span>Help & demo guide</span>}
        </button>
        {onCollapse && (
          <button
            type="button"
            className="admin-sidebar-utility admin-collapse"
            onClick={onCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            <Icon
              name="collapse"
              size={19}
              className={collapsed ? 'rotate-180' : ''}
            />
            {!collapsed && <span>Collapse sidebar</span>}
          </button>
        )}
        {!collapsed && (
          <p className="admin-sidebar-footnote">
            Made for a fresher kind of business.
          </p>
        )}
      </div>
    </div>
  )
}
