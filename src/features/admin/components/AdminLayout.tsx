import { AdminRefreshButton } from './AdminRefreshButton'
import { adminText } from '@/components/admin/adminText'
import { useManagement } from '@/features/management/context/ManagementContext'
import { text } from '@/features/management/types'
import { useEffect, useRef, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { signOutAdmin } from '@/features/auth/utils/adminAuth'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { Popover } from '@/components/admin/Popover'
import { Avatar, Field } from '@/components/admin/Primitives'
import { OrderPreviewDialog } from '@/components/admin/OrderPreviewDialog'
import { AdminSidebar } from './AdminSidebar'
import { WorkspaceSearch } from './WorkspaceSearch'
import { canViewAdminPath, firstAdminPath, type AdminSession } from '@/features/auth/utils/adminAuth'
import { useAdmin } from '../context/AdminContext'
import '../styles/admin.css'
import '../styles/polish.css'
export function AdminLayout({ session }: { session: AdminSession }) {
  const admin = useAdmin()
  const management = useManagement()
  const shellRef = useRef<HTMLDivElement>(null)
  const headerRef = useRef<HTMLElement>(null)
  const location = useLocation()
  const navigate = useNavigate()
  const [signingOut, setSigningOut] = useState(false)
  const [collapsed, setCollapsed] = useState(
    () => window.matchMedia('(max-width: 1199px)').matches,
  )
  const [drawer, setDrawer] = useState(false)
  const [panel, setPanel] = useState<
    'search' | 'profile' | 'reset' | 'help' | null
  >(null)
  const [name, setName] = useState(admin.state.profileName)
  const [profileError, setProfileError] = useState('')
  const parts = location.pathname.split('/').filter(Boolean)
  const module = parts[0] ?? 'dashboard'
  const titles: Record<string, string> = {
    'service-desk': 'Service desk',
    support: 'Order support',
    reviews: 'Reviews',
    referrals: 'Referral rewards',
    privacy: 'Privacy requests',
    kyc: 'Staff KYC',
    advances: 'Salary advances',
    'staff-accounts': 'CRM Accounts',
    staff: 'Staff Management',
    inventory: 'Inventory',
    expenses: 'Expenses',
    income: 'Income',
    offers: 'Offers',
    franchise: 'Franchise',
    reports: 'Reports',
    permissions: 'Permissions',
    'audit-logs': 'Audit logs',
    settings: 'Settings',
    dashboard: 'Dashboard',
    branches: 'Branches',
    customers: 'Customers',
    catalogue: 'Services & Pricing',
    orders: 'Orders',
    billing: 'Billing',
    delivery: 'Delivery',
    payments: 'Payments',
    wallet: 'Wallets',
  }
  const label = titles[module] ?? 'Workspace'
  const managementModule = [
    'staff',
    'inventory',
    'expenses',
    'offers',
    'permissions',
  ].includes(module)
    ? (module as 'staff' | 'inventory' | 'expenses' | 'offers' | 'permissions')
    : null
  const managedDetail = managementModule
    ? management.state.records[managementModule].find(
        (row) => row.id === parts[1],
      )
    : undefined
  const detail =
    module === 'service-desk'
      ? (titles[parts[1] ?? 'support'] ?? 'Request')
      : managedDetail
        ? text(managedDetail, 'name')
        : module === 'orders'
          ? parts[1] === 'new'
            ? 'Create order'
            : admin.state.orders.find((row) => row.id === parts[1])?.id
          : module === 'billing'
            ? admin.state.orders.find((row) => row.id === parts[1])
                ?.invoiceNumber
            : module === 'delivery'
              ? admin.state.deliveries.find((row) => row.id === parts[1])?.id
              : module === 'payments'
                ? parts[1] === 'collections'
                  ? 'Pending collections'
                  : admin.state.payments.find((row) => row.id === parts[1])?.id
                : module === 'wallet' || module === 'customers'
                  ? admin.state.customers.find((row) => row.id === parts[1])
                      ?.name
                  : module === 'branches'
                    ? admin.state.branches.find((row) => row.id === parts[1])
                        ?.name
                    : admin.state.catalogue.find((row) => row.id === parts[1])
                        ?.name
  const notices = admin.state.notices.filter(
    (row) => admin.branchId === 'all' || row.branchId === admin.branchId,
  )
  const unread = notices.filter((row) => !row.read).length
  useEffect(() => {
    const header = headerRef.current!
    const update = () =>
      shellRef.current?.style.setProperty(
        '--admin-topbar-height',
        `${header.getBoundingClientRect().height}px`,
      )
    update()
    const observer = new ResizeObserver(update)
    observer.observe(header)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    setDrawer(false)
    setPanel(null)
  }, [location.pathname])
  useEffect(() => {
    const viewport = window.matchMedia('(max-width: 1199px)')
    const update = () => {
      setCollapsed(viewport.matches)
      setDrawer(false)
    }
    viewport.addEventListener('change', update)
    return () => viewport.removeEventListener('change', update)
  }, [])
  useEffect(() => {
    document.title = `${detail ?? label} | Zippy Super Admin`
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [location.pathname, detail, label])
  useEffect(() => {
    if (!admin.message) return
    const timer = setTimeout(admin.dismissMessage, 6000)
    return () => clearTimeout(timer)
  }, [admin.message])
  return (
    <div
      ref={shellRef}
      className={`admin-shell admin-redesigned ${collapsed ? 'sidebar-collapsed' : ''} ${management.state.settings.density === 'Compact' ? 'is-compact' : ''}`}
    >
      <a className="skip-link" href="#admin-page-content">
        Skip to content
      </a>
      <aside className="admin-sidebar">
        <AdminSidebar
          session={session}
          branchId={admin.branchId}
          collapsed={collapsed}
          onHelp={() => setPanel('help')}
          onCollapse={() => setCollapsed(!collapsed)}
        />
      </aside>
      <div className="admin-main">
        <header ref={headerRef} className="admin-topbar">
          <button
            type="button"
            className="admin-icon-button admin-mobile-menu"
            aria-label="Open navigation"
            onClick={() => setDrawer(true)}
          >
            <Icon name="menu" />
          </button>
          <nav aria-label="Breadcrumb" className="admin-breadcrumb">
            <ol>
              <li>
                <Link to="/dashboard">Workspace</Link>
              </li>
              <li aria-hidden="true">
                <Icon name="chevron" size={13} />
              </li>
              <li>
                {parts[1] ? (
                  <Link to={`/${module}`}>{label}</Link>
                ) : (
                  <span aria-current="page">{label}</span>
                )}
              </li>
              {parts[1] && (
                <>
                  <li aria-hidden="true">
                    <Icon name="chevron" size={13} />
                  </li>
                  <li aria-current="page">{detail ?? 'Details'}</li>
                </>
              )}
            </ol>
          </nav>
          <div className="admin-topbar-actions">
            <AdminRefreshButton />
            <button
              type="button"
              className="admin-workspace-search"
              onClick={() => setPanel('search')}
              aria-label="Search workspace"
            >
              <Icon name="search" size={19} />
              <span>Search workspace</span>
            </button>
            <label className="admin-branch-select">
              <Icon name="building" size={17} />
              <span className="sr-only">Branch scope</span>
              <select
                value={admin.branchId}
                onChange={(event) => admin.setBranchId(event.target.value)}
              >
                <option value="all">All branches</option>
                {admin.state.branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </label>
            <Popover
              label={`Notifications, ${unread} unread`}
              trigger={
                <span className="admin-notification-trigger">
                  <Icon name="bell" size={21} />
                  {unread > 0 && <span>{unread}</span>}
                </span>
              }
            >
              {(close) => (
                <>
                  <div className="admin-menu-heading">
                    <strong>
                      Notifications <small>{unread} unread</small>
                    </strong>
                    <button type="button" onClick={admin.readAll}>
                      Mark all read
                    </button>
                  </div>
                  <div className="admin-notices">
                    {notices.length ? (
                      notices.slice(0, 7).map((notice) => (
                        <button
                          type="button"
                          key={notice.id}
                          className={notice.read ? '' : 'notice-unread'}
                          onClick={() => {
                            admin.readNotice(notice.id)
                            close()
                            if (notice.orderId) admin.openOrder(notice.orderId)
                            else admin.notify(notice.detail)
                          }}
                        >
                          <span className="notice-icon">
                            <Icon
                              name={notice.orderId ? 'receipt' : 'building'}
                              size={18}
                            />
                          </span>
                          <span>
                            <strong>{adminText(notice.title)}</strong>
                            <small>{adminText(notice.detail)}</small>
                          </span>
                          {!notice.read && <i aria-label="Unread" />}
                        </button>
                      ))
                    ) : (
                      <p className="admin-menu-empty">
                        You’re all caught up for this branch.
                      </p>
                    )}
                  </div>
                </>
              )}
            </Popover>
            <Popover
              label="Open profile menu"
              trigger={
                <>
                  <Avatar name={admin.state.profileName} />
                  <span className="admin-profile-caption">
                    <strong>{admin.state.profileName}</strong>
                    <small>Super Admin</small>
                  </span>
                  <Icon name="chevronDown" size={15} />
                </>
              }
            >
              {(close) => (
                <div className="admin-profile-menu">
                  <div>
                    <strong>{admin.state.profileName}</strong>
                    <small>Super Admin · workspace</small>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setName(admin.state.profileName)
                      setProfileError('')
                      close()
                      setPanel('profile')
                    }}
                  >
                    <Icon name="user" size={17} />
                    View profile
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      close()
                      setPanel('help')
                    }}
                  >
                    <Icon name="help" size={17} />
                    Workspace guide
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      close()
                      setPanel('reset')
                    }}
                  >
                    <Icon name="refresh" size={17} />
                    Reset data
                  </button>
                  <button type="button" disabled={signingOut} onClick={() => {
                    setSigningOut(true)
                    void signOutAdmin().then(() => { close(); navigate('/login', { replace: true }) })
                      .catch(problem => { admin.notify(problem instanceof Error ? problem.message : 'Unable to sign out.'); setSigningOut(false) })
                  }}>
                    <Icon name="logout" size={17} />
                    {signingOut ? 'Signing out…' : 'Sign out'}
                  </button>
                </div>
              )}
            </Popover>
          </div>
        </header>
        <main id="admin-page-content" tabIndex={-1} className="admin-content">
          {canViewAdminPath(session, location.pathname, admin.branchId) ? <Outlet /> : <div role="alert" className="admin-callout"><h1>Access unavailable</h1><p>Your Admin role does not include this screen in the selected branch.</p><Link to={firstAdminPath(session, admin.branchId)}>Open an available screen</Link></div>}
        </main>
        <footer className="admin-workspace-footer">
          <span>{management.state.settings.businessName} · Super Admin</span>
          <span>Static workspace</span>
        </footer>
      </div>
      {drawer && (
        <Dialog
          title="Your workspace"
          onClose={() => setDrawer(false)}
          className="admin-drawer"
        >
          <AdminSidebar
            session={session}
            branchId={admin.branchId}
            onNavigate={() => setDrawer(false)}
            onHelp={() => {
              setDrawer(false)
              setPanel('help')
            }}
          />
        </Dialog>
      )}
      {panel === 'search' && <WorkspaceSearch onClose={() => setPanel(null)} />}
      {panel === 'profile' && (
        <Dialog
          title="Your profile"
          onClose={() => setPanel(null)}
          className="admin-dialog"
        >
          <form
            className="admin-dialog-body"
            onSubmit={(event) => {
              event.preventDefault()
              if (name.trim().length < 2) {
                setProfileError('Enter at least two characters.')
                return
              }
              admin.saveProfile(name.trim())
              setPanel(null)
            }}
          >
            <Avatar name={name || 'Admin'} size="large" />
            <Field label="Display name">
              <input
                value={name}
                required
                minLength={2}
                maxLength={60}
                onChange={(event) => setName(event.target.value)}
              />
            </Field>
            {profileError && (
              <p className="admin-error" role="alert">
                {profileError}
              </p>
            )}
            <p className="admin-callout">
              Role: Super Admin. Profile changes are local to this workspace;
              access permissions are not being changed.
            </p>
            <div className="admin-form-actions">
              <Button variant="secondary" onClick={() => setPanel(null)}>
                Cancel
              </Button>
              <Button type="submit">Save profile</Button>
            </div>
          </form>
        </Dialog>
      )}
      {panel === 'reset' && (
        <Dialog
          title="Start with a fresh workspace?"
          onClose={() => setPanel(null)}
          className="admin-dialog"
        >
          <div className="admin-dialog-body">
            <p>
              Reset all sample branches, customers, services, orders, tasks,
              notifications, payments, refunds, wallet entries and delivery
              assignments. Your local edits will be discarded.
            </p>
            <div className="admin-form-actions">
              <Button variant="secondary" onClick={() => setPanel(null)}>
                Keep my changes
              </Button>
              <Button
                onClick={() => {
                  admin.resetDemo()
                  setPanel(null)
                }}
              >
                Reset workspace
              </Button>
            </div>
          </div>
        </Dialog>
      )}
      {panel === 'help' && (
        <Dialog
          title="Workspace guide"
          onClose={() => setPanel(null)}
          className="admin-dialog"
        >
          <div className="admin-dialog-body">
            <p>
              Use the branch selector to focus your overview and customer lists.
              Search finds any branch, customer or catalogue item.
            </p>
            <p>
              Add or edit records using each page’s forms. Open an order to
              advance its stage or record a collection; the dashboard and
              customer totals update together.
            </p>
            <p>
              Catalogue rates are global. Existing order prices remain as
              originally recorded. A paused branch stays in historical reports.
              Wallet movements and refund caps are validated locally; active
              route assignments control their order’s tracking.
            </p>
            <p className="admin-callout">
              Records are stored locally for this session. Payments, messages
              and delivery updates do not contact external services.
            </p>
            <Button variant="secondary" onClick={() => setPanel(null)}>
              Got it
            </Button>
          </div>
        </Dialog>
      )}
      {admin.orderId && <OrderPreviewDialog />}
      {admin.message && (
        <div className="admin-toast" role="status">
          <Icon name="checkCircle" size={20} />
          <p>{adminText(admin.message)}</p>
          <button
            type="button"
            aria-label="Dismiss update"
            onClick={admin.dismissMessage}
          >
            <Icon name="close" size={17} />
          </button>
        </div>
      )}
    </div>
  )
}
