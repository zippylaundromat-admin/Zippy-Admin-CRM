import { CrmRouteGuard } from '../access/CrmAccessProvider'
import { useCrmAccess, demoProfiles, type ProfileKey } from '../access/CrmAccessContext'
import { setDemoSession } from '@/features/auth/utils/demoSession'
import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { Icon, type IconName } from '@/components/ui/Icon'
import { BrandMark } from '@/components/ui/BrandMark'
import { Dialog } from '@/features/crm/components/CrmDialog'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { dayKey, shiftDay } from '@/utils/date'
import { useCrm } from '../context/CrmContext'
import { CrmPopupLinks } from './CrmPopupLinks'
const links: { to: string; label: string; icon: IconName }[] = [
  { to: '/crm/dashboard', label: 'Overview', icon: 'grid' },
  { to: '/crm/orders', label: 'Orders', icon: 'receipt' },
  { to: '/crm/delivery', label: 'Rider assignments', icon: 'truck' },
  { to: '/crm/tracking', label: 'Tracking', icon: 'truck' },
  { to: '/crm/customers', label: 'Customers', icon: 'users' },
  { to: '/crm/collections', label: 'Collections', icon: 'wallet' },
  { to: '/crm/billing', label: 'Billing', icon: 'coins' },
  { to: '/crm/payments', label: 'Payments', icon: 'coins' },
  { to: '/crm/wallet', label: 'Wallet', icon: 'wallet' },
  { to: '/crm/expenses', label: 'Expenses', icon: 'receipt' },
  { to: '/crm/income', label: 'Income', icon: 'coins' },
  { to: '/crm/staff', label: 'Staff', icon: 'users' },
  { to: '/crm/inventory', label: 'Inventory', icon: 'layers' },
  { to: '/crm/offers', label: 'Offers', icon: 'sparkle' },
  { to: '/crm/reports', label: 'Reports', icon: 'chart' },
]
export function CrmLayout() {
  const access = useCrmAccess(), admin = useAdmin(), crm = useCrm(), location = useLocation(), main = useRef<HTMLElement>(null), [info, setInfo] = useState<'notifications' | 'profile' | null>(null), [menu, setMenu] = useState(false)
  const listRoute = links.some(link => link.to === location.pathname)
  const showPeriod = listRoute && !['/crm/customers'].includes(location.pathname)
  const visibleLinks = links.filter(link => access.can(link.to.split('/')[2] ?? 'dashboard'))
  const signOut = () => setDemoSession(null)
  const title = location.pathname === '/crm/orders/new' ? 'New order' : links.find(link => location.pathname === link.to || location.pathname.startsWith(`${link.to}/`))?.label ?? 'CRM workspace'
  const notices = admin.state.notices.filter(notice => admin.branchId === 'all' || notice.branchId === admin.branchId), unread = notices.filter(notice => !notice.read).length
  useEffect(() => { document.title = `${title} | Zippy CRM`; main.current?.focus({ preventScroll: true }) }, [location.pathname, title])
  useEffect(() => { if (!admin.message) return; const timer = setTimeout(admin.dismissMessage, 5000); return () => clearTimeout(timer) }, [admin.message, admin.dismissMessage])
  return <CrmPopupLinks><div className="crm-shell">
    <a className="crm-skip" href="#crm-content">Skip to CRM content</a>
    <aside className="crm-rail"><Link to="/crm/dashboard" className="crm-rail-brand" aria-label="Zippy CRM overview"><BrandMark /><span>CRM</span></Link><nav aria-label="CRM navigation">{visibleLinks.map(link => <NavLink key={link.to} to={link.to} title={link.label} className={({ isActive }) => `${isActive ? 'is-active' : ''} ${['/crm/dashboard', '/crm/orders', '/crm/collections'].includes(link.to) ? 'crm-mobile-primary' : ''}`}><Icon name={link.icon} size={23} /><span>{link.label}</span></NavLink>)}<button className="crm-more-nav" type="button" onClick={() => setMenu(true)} aria-label="All CRM modules"><Icon name="menu" size={22} /><span>More</span></button></nav><div className="crm-rail-bottom"><button type="button" onClick={() => setInfo('profile')} aria-label="CRM profile"><span>ZT</span></button><Link to="/login" onClick={signOut} aria-label="Sign out of CRM"><Icon name="logout" size={21} /><span>Sign out</span></Link></div></aside>
    <div className="crm-workspace"><header className="crm-topbar"><div className="crm-wordmark"><strong>zippy<span> / CRM</span></strong><small>BRANCH OPERATIONS</small></div><div className="crm-topbar-right"><label className="crm-branch"><Icon name="building" size={18} /><span className="sr-only">CRM branch</span><select value={admin.branchId} onChange={event => admin.setBranchId(event.target.value)}><option value="all">All assigned branches</option>{admin.state.branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}{branch.status === 'Paused' ? ' · paused' : ''}</option>)}</select></label><button type="button" className="crm-notification" aria-label={`CRM notifications, ${unread} unread`} onClick={() => setInfo('notifications')}><Icon name="bell" size={21} />{unread > 0 && <span>{unread}</span>}</button><button type="button" className="crm-profile" aria-label="CRM profile and sign out" onClick={() => setInfo('profile')}><span>ZT</span><div><strong>Zippy team</strong><small>{demoProfiles[access.profile].label}</small></div><Icon name="chevronDown" size={14} /></button></div></header>
      <main id="crm-content" className="crm-main" ref={main} tabIndex={-1}><div className="crm-page-intro"><div><p className="crm-eyebrow">BRANCH WORKSPACE</p><h1>{title === 'Overview' ? 'Branch overview' : title}</h1></div><div className="crm-page-actions">{access.can('orders', 'manage') && location.pathname === '/crm/orders' && <Link className="crm-button crm-button-blue" to="/crm/orders/new"><Icon name="plus" size={18} />New order</Link>}</div></div>
        {listRoute && <div className="crm-command-bar"><label className="crm-search"><Icon name="search" size={18} /><span className="sr-only">Search CRM records</span><input type="search" placeholder="Search orders, customers, tasks…" value={crm.search} onChange={event => crm.setSearch(event.target.value)} /></label>{showPeriod && <><div className="crm-period" role="group" aria-label="CRM date range">{([{ key: 'today', label: 'Day' }, { key: 'week', label: '7 days' }, { key: 'month', label: '30 days' }] as const).map(item => <button key={item.key} type="button" aria-pressed={crm.range === item.key} onClick={() => crm.setRange(item.key)}>{item.label}</button>)}</div><label className="crm-date"><Icon name="calendar" size={17} /><span className="sr-only">Period ending date</span><input type="date" required max={shiftDay(dayKey(), 30)} value={crm.date} onChange={event => { if (event.target.value && event.target.value <= shiftDay(dayKey(), 30)) crm.setDate(event.target.value) }} /></label></>}</div>}

        <CrmRouteGuard key={access.profile}><Outlet /></CrmRouteGuard>

      </main>
    </div>
    {menu && <Dialog title="Your CRM workspace" className="crm-dialog" onClose={() => setMenu(false)}><nav className="crm-module-menu" aria-label="All CRM modules">{visibleLinks.map(link => <NavLink key={link.to} to={link.to} onClick={() => setMenu(false)}><Icon name={link.icon} size={22} /><span>{link.label}</span></NavLink>)}</nav></Dialog>}
    {admin.message && <div className="crm-toast" role="status"><Icon name="checkCircle" size={20} /><span>{admin.message}</span><button type="button" aria-label="Dismiss CRM message" onClick={admin.dismissMessage}><Icon name="close" size={18} /></button></div>}
    {info && <Dialog title={info === 'profile' ? 'Your CRM workspace' : 'Branch notifications'} onClose={() => setInfo(null)} className="crm-dialog"><div className="crm-form">{info === 'profile' ? <><div className="crm-profile-card"><span>ZT</span><h3>Zippy team</h3><p>crm@gmail.com · {demoProfiles[access.profile].label}</p></div><label>Workspace profile<select value={access.profile} onChange={event => { access.setProfile(event.target.value as ProfileKey); setInfo(null) }}>{Object.entries(demoProfiles).map(([key, profile]) => <option key={key} value={key}>{profile.label} · {profile.branches.join(', ')}</option>)}</select></label><Link className="crm-button" to="/login" onClick={signOut}>Sign out / switch account</Link></> : <>{notices.length ? notices.map(notice => <button type="button" className={`crm-notice ${notice.read ? 'is-read' : ''}`} key={notice.id} onClick={() => admin.readNotice(notice.id)}><strong>{notice.title}</strong><span>{notice.detail}</span><small>{notice.read ? 'Read' : 'Click to mark read'}</small></button>) : <p>No notifications for this branch.</p>}<button type="button" className="crm-button crm-button-light" onClick={() => notices.filter(notice => !notice.read).forEach(notice => admin.readNotice(notice.id))}>Mark branch notifications read</button></>}</div></Dialog>}
  </div></CrmPopupLinks>
}
