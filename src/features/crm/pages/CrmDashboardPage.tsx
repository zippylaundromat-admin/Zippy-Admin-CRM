import { Link } from 'react-router-dom'
import { Icon } from '@/components/ui/Icon'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { money } from '@/utils/date'
import { useCrm } from '../context/CrmContext'
import { inPeriod, matchesSearch } from '../utils/filters'
import { CrmOrderQueue } from '../components/CrmOrderQueue'
import { CrmTasks } from '../components/CrmTasks'
export function CrmDashboardPage() {
  const admin = useAdmin(), crm = useCrm()
  const scoped = admin.state.orders.filter(order => (admin.branchId === 'all' || order.branchId === admin.branchId) && inPeriod(order.createdAt, crm.from, crm.date) && matchesSearch(crm.search, order.id, order.snapshot.customer, order.snapshot.phone, order.serviceName))
  const pending = scoped.filter(order => !['Delivered', 'Cancelled'].includes(order.status)), ready = scoped.filter(order => order.status === 'Ready'), dues = scoped.reduce((sum, order) => sum + orderDue(order), 0)
  const payments = admin.state.payments.filter(payment => payment.status === 'Succeeded' && payment.purpose === 'Order' && payment.method !== 'Wallet' && (admin.branchId === 'all' || payment.branchId === admin.branchId) && inPeriod(payment.createdAt, crm.from, crm.date) && matchesSearch(crm.search, payment.orderId, admin.state.customers.find(customer => customer.id === payment.customerId)?.name ?? '', admin.state.orders.find(order => order.id === payment.orderId)?.serviceName ?? ''))
  const collections = payments.reduce((sum, payment) => sum + payment.amount, 0)
  const processed = scoped.filter(order => order.status === 'Delivered').length, deliverable = scoped.filter(order => order.status !== 'Cancelled').length, percent = deliverable ? Math.round(processed / deliverable * 100) : 0
  return <>
    <section className="crm-spotlight"><div><span className="crm-live-label"><i />THE BRANCH PULSE</span><h2>Every order is a promise.<br /><span>Let’s keep them moving.</span></h2><p>{pending.length} active orders to care for. {ready.length} ready for their next chapter.</p><Link to="/crm/orders">Open the work queue <Icon name="chevron" size={17} /></Link></div><div className="crm-spotlight-progress"><div className="crm-progress-ring" style={{ background: `conic-gradient(#E83E83 ${percent}%, #ffffff20 0)` }}><span><strong>{percent}%</strong><small>delivered</small></span></div><p><strong>{processed} of {deliverable}</strong> selected-period orders completed</p></div></section>
    <section className="crm-kpi-strip" aria-label="CRM key performance indicators">{[
      { label: 'Orders received', value: String(scoped.length), note: 'Created in the selected period', icon: 'receipt' as const, to: '/crm/orders', tone: 'blue' },
      { label: 'In your work queue', value: String(pending.length), note: `${ready.length} ready for handover`, icon: 'clock' as const, to: '/crm/orders', tone: 'pink' },
      { label: 'Collections recorded', value: money(collections), note: `${payments.length} receipts · excludes wallet & refunds`, icon: 'wallet' as const, to: '/crm/collections', tone: 'blue' },
      { label: 'Outstanding balance', value: money(dues), note: 'Selected-period order dues', icon: 'coins' as const, to: '/crm/collections', tone: 'pink' },
    ].map(metric => <Link className={`crm-kpi is-${metric.tone}`} key={metric.label} to={metric.to}><span><Icon name={metric.icon} size={19} />{metric.label}</span><strong>{metric.value}</strong><small>{metric.note}</small><Icon name="chevron" size={16} className="crm-kpi-arrow" /></Link>)}</section>
    <div className="crm-dashboard-grid"><CrmOrderQueue compact /><CrmTasks compact /></div>
    <div className="crm-bottom-banner"><span className="crm-bottom-icon"><Icon name="sparkle" size={23} /></span><div><strong>A thoughtful follow-up goes a long way.</strong><p>Review outstanding balances and keep your customer conversations clear.</p></div><Link to="/crm/collections">Review collections <Icon name="chevron" size={17} /></Link></div>
  </>
}
