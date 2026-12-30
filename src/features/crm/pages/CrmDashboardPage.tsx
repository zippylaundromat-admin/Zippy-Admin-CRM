import { useEffect, useState } from 'react'
import type { AdminOrder, Payment } from '@/types/admin'
import { Icon, type IconName } from '@/components/ui/Icon'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { dayKey, displayDate, money } from '@/utils/date'
import { useCrm } from '../context/CrmContext'
import { useCrmAccess } from '../access/CrmAccessContext'
import { inPeriod, matchesSearch } from '../utils/filters'
import { Dialog } from '../components/CrmDialog'
import { CrmBadge, CrmSkeleton, CrmSkeletonBar } from '../components/CrmPrimitives'
import { CrmOrderDialog } from '../components/CrmOrderDialog'
import { CrmRiderBadge } from '../delivery/CrmRiderBadge'
import { getSupabaseClient } from '@/lib/supabase/client'
import { readCrmOverviewPayments } from './crmOverviewRepository'
import './crm-overview.css'

type Queue = 'new' | 'processing' | 'ready' | 'routes'
type Detail = Queue | 'active' | 'collections' | 'dues'
const queueLabels: Record<Queue, string> = { new: 'New orders', processing: 'Processing', ready: 'Ready', routes: 'With riders' }
const detailLabels: Record<Detail, string> = { ...queueLabels, active: 'Active orders', collections: 'Collections', dues: 'Outstanding balances' }

export function CrmDashboardPage() {
  const admin = useAdmin(), crm = useCrm(), access = useCrmAccess()
  const [queue, setQueue] = useState<Queue>('new'), [detail, setDetail] = useState<Detail | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [paymentState, setPaymentState] = useState<{ rows: Payment[]; loading: boolean; error: string }>({ rows: [], loading: true, error: '' })
  const canViewPayments = access.can('payments', 'view')
  useEffect(() => {
    if (!canViewPayments) { setPaymentState({ rows: [], loading: false, error: '' }); return }
    let active = true, pending = false, running = false
    let timer: number | undefined
    const refresh = () => {
      pending = true
      window.clearTimeout(timer)
      timer = window.setTimeout(async () => {
        if (!active || running) return
        pending = false; running = true
        try {
          const rows = await readCrmOverviewPayments(crm.from, crm.date)
          if (active) setPaymentState({ rows, loading: false, error: '' })
        } catch (problem) {
          if (active) setPaymentState(previous => ({ ...previous, loading: false, error: problem instanceof Error ? problem.message : 'Unable to load Supabase collections.' }))
        } finally {
          running = false
          if (active && pending) refresh()
        }
      }, 120)
    }
    setPaymentState(previous => ({ ...previous, loading: true, error: '' }))
    refresh()
    const client = getSupabaseClient()
    const channel = client.channel(`crm-overview-financial-updates:${access.profile}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_order_live_updates' }, refresh)
      .subscribe(status => { if (status === 'SUBSCRIBED') refresh() })
    const fallback = window.setInterval(() => { if (document.visibilityState === 'visible') refresh() }, 30000)
    const visibility = () => { if (document.visibilityState === 'visible') refresh() }
    document.addEventListener('visibilitychange', visibility)
    return () => {
      active = false; window.clearTimeout(timer); window.clearInterval(fallback)
      document.removeEventListener('visibilitychange', visibility)
      void client.removeChannel(channel)
    }
  }, [access.profile, canViewPayments, crm.from, crm.date])
  const ordersById = new Map(admin.state.orders.map(order => [order.id, order]))
  const ordersByBackendId = new Map(admin.state.orders.flatMap(order => order.backendId ? [[order.backendId, order] as const] : []))
  const scoped = admin.state.orders.filter(order => (admin.branchId === 'all' || order.branchId === admin.branchId) && inPeriod(order.createdAt, crm.from, crm.date) && matchesSearch(crm.search, order.id, order.backendId ?? '', order.snapshot.customer, order.snapshot.phone, order.snapshot.branch, order.serviceName)).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id, undefined, { numeric: true }))
  const liveRoutes = new Set(admin.state.deliveries.filter(route => ['Scheduled', 'On route'].includes(route.status)).map(route => route.orderId))
  const active = scoped.filter(order => !['Delivered', 'Cancelled'].includes(order.status))
  const groups: Record<Queue, AdminOrder[]> = {
    new: active.filter(order => order.status === 'Pending'),
    processing: active.filter(order => order.status === 'In progress'),
    ready: active.filter(order => order.status === 'Ready'),
    routes: active.filter(order => liveRoutes.has(order.id)),
  }
  const dues = scoped.filter(order => orderDue(order) > 0).sort((a, b) => orderDue(b) - orderDue(a))
  const orderValue = (value: number) => admin.ordersError ? '—' : admin.ordersLoading ? '…' : String(value)
  const orderNote = admin.ordersError ? 'Supabase bookings unavailable' : admin.ordersLoading ? '' : 'Selected order date range'
  const payments = paymentState.rows.filter(payment => {
    const order = ordersByBackendId.get(payment.orderId) ?? ordersById.get(payment.orderId)
    return payment.method !== 'Wallet' && (admin.branchId === 'all' || payment.branchId === admin.branchId) && inPeriod(payment.createdAt, crm.from, crm.date) && matchesSearch(crm.search, payment.id, payment.orderId, payment.reference, order?.snapshot.customer ?? '', order?.snapshot.phone ?? '', order?.snapshot.branch ?? '', order?.serviceName ?? '')
  }).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const metrics: { key: Detail; label: string; value: string; note: string; icon: IconName; tone: string }[] = [
    { key: 'active', label: 'Active orders', value: orderValue(active.length), note: orderNote, icon: 'layers', tone: 'blue' },
    { key: 'ready', label: 'Ready for handover', value: orderValue(groups.ready.length), note: admin.ordersError ? orderNote : 'Awaiting next step', icon: 'checkCircle', tone: 'teal' },
    ...(canViewPayments ? [{ key: 'collections' as const, label: 'Collections', value: paymentState.error ? '—' : paymentState.loading ? '…' : money(payments.reduce((sum, payment) => sum + payment.amount, 0)), note: paymentState.error ? 'Supabase receipts unavailable' : 'Selected period · cash & digital', icon: 'wallet' as const, tone: 'blue' }] : []),
    { key: 'dues', label: 'Outstanding', value: admin.ordersError ? '—' : admin.ordersLoading ? '…' : money(dues.reduce((sum, order) => sum + orderDue(order), 0)), note: admin.ordersError || admin.ordersLoading ? orderNote : `${dues.length} orders with a balance`, icon: 'coins', tone: 'pink' },
  ]
  const selected = ordersById.get(selectedId ?? '')
  const detailRows = detail === 'active' ? active : detail === 'dues' ? dues : detail && detail !== 'collections' ? groups[detail] : []
  const contextKey = `${admin.branchId}-${crm.search}-${crm.from}-${crm.date}`
  return <div className="crm-overview">
    <section className="co-metrics" aria-label="Branch operational KPIs">{metrics.map(metric => <button type="button" className={`co-metric co-tone-${metric.tone}`} key={metric.key} onClick={() => setDetail(metric.key)} aria-label={`View ${metric.label.toLowerCase()}: ${metric.value}`}>
      <span className="co-metric-top"><span>{metric.label}</span><span className="co-metric-icon"><Icon name={metric.icon} size={18} /></span></span>
      <strong>{metric.value === '…' ? <CrmSkeletonBar label={`Loading ${metric.label}`} /> : metric.value}</strong><span className="co-metric-note">{metric.note}</span>
    </button>)}</section>

    <section className="co-queue" aria-labelledby="co-queue-title">
      <header className="co-queue-heading"><div className="co-queue-title"><span className="co-queue-icon"><Icon name="receipt" size={23} /></span><div><h2 id="co-queue-title">{queueLabels[queue]}<span className="co-count" aria-label={`${groups[queue].length} orders`}>{groups[queue].length}</span></h2><p>{queue === 'new' ? 'Incoming branch orders, newest first' : 'Open branch orders'}</p></div></div><button type="button" className="co-view-all" onClick={() => setDetail(queue)}>View all<Icon name="eye" size={16} /></button></header>
      <div className="co-queue-toolbar"><div className="co-queue-tabs" role="group" aria-label="Overview order queues">{(Object.keys(queueLabels) as Queue[]).map(key => <button key={key} type="button" aria-pressed={queue === key} onClick={() => setQueue(key)}>{queueLabels[key]}<span>{groups[key].length}</span></button>)}</div><span className="co-queue-scope">{crm.from === crm.date ? displayDate(crm.date, true) : `${displayDate(crm.from, true)} – ${displayDate(crm.date, true)}`}</span></div>
      <OverviewOrderList key={`${contextKey}-${queue}`} rows={groups[queue]} onView={setSelectedId} pageSize={4} />
    </section>

    {detail && (detail !== 'collections' || canViewPayments) && <Dialog title={detailLabels[detail]} className="co-detail-popup" onClose={() => setDetail(null)}>
      {detail === 'collections' ? <div className="co-receipts"><div className="co-dialog-summary"><span>{displayDate(crm.from, true)}{crm.from !== crm.date ? ` – ${displayDate(crm.date, true)}` : ''} · {payments.length} receipts</span><strong>{paymentState.loading ? <CrmSkeletonBar label="Loading collections" /> : metrics.find(metric => metric.key === 'collections')?.value}</strong></div>{paymentState.error ? <div className="co-empty" role="alert"><span><Icon name="wallet" size={26} /></span><h3>Collections unavailable</h3><p>{paymentState.error}</p></div> : paymentState.loading ? <CrmSkeleton variant="list" rows={4} /> : <ReceiptList key={`${contextKey}-${crm.from}-${crm.date}`} payments={payments} onView={id => { const order = ordersByBackendId.get(id) ?? ordersById.get(id); if (order) setSelectedId(order.id) }} />}</div> : <OverviewOrderList key={`${contextKey}-${detail}`} rows={detailRows} onView={setSelectedId} pageSize={5} balance={detail === 'dues'} />}
    </Dialog>}
    {selected && <CrmOrderDialog order={selected} onClose={() => setSelectedId(null)} />}
  </div>
}

function OverviewOrderList({ rows, onView, pageSize, balance = false }: { rows: AdminOrder[]; onView: (id: string) => void; pageSize: number; balance?: boolean }) {
  const admin = useAdmin(), [requestedPage, setPage] = useState(1)
  const pages = Math.max(1, Math.ceil(rows.length / pageSize)), page = Math.min(requestedPage, pages)
  const today = dayKey()
  if (admin.ordersLoading && !admin.ordersError) return <CrmSkeleton variant="rows" rows={pageSize} />
  if (!rows.length) return <div className="co-empty" role={admin.ordersError ? 'alert' : undefined}><span><Icon name={admin.ordersError ? 'info' : 'checkCircle'} size={26} /></span><h3>{admin.ordersError ? 'Orders unavailable' : admin.ordersLoading ? 'Loading branch orders' : 'No orders in this queue'}</h3><p>{admin.ordersError || (admin.ordersLoading ? 'Reading branch-authorized Supabase bookings.' : admin.state.orders.length ? 'Try another queue, branch, date range or search.' : 'New branch orders will appear here.')}</p></div>
  return <div className="co-order-list">
    <div className="co-column-labels" aria-hidden="true"><span>Order / customer</span><span>Service</span><span>Due</span><span>Rider / status</span><span>{balance ? 'Balance' : 'Total'}</span><span>Action</span></div>
    {rows.slice((page - 1) * pageSize, page * pageSize).map(order => {
      const route = admin.state.deliveries.find(task => task.orderId === order.id && ['Scheduled', 'On route'].includes(task.status))
      const rider = admin.state.agents.find(agent => agent.id === route?.agentId)
      return <article className="co-order" key={order.id} aria-label={`${order.id}, ${order.snapshot.customer}`}>
        <div className="co-order-person"><span className="co-avatar" aria-hidden="true">{order.snapshot.customer.split(' ').map(part => part[0]).slice(0, 2).join('')}</span><div><button type="button" onClick={() => onView(order.id)}>{order.snapshot.customer}</button><small>{order.id} · {order.snapshot.branch}</small></div></div>
        <div className="co-order-service"><strong>{order.serviceName}</strong><small>{order.sourceApplication === 'partner' ? `Rider Booking${order.creatorName ? ` – Created by ${order.creatorName}` : ''}` : order.mode === 'Branch drop-off' ? 'Branch drop-off' : 'Pickup & delivery'}</small></div>
        <div className="co-order-due"><strong className={order.dueDate < today && !['Delivered', 'Cancelled'].includes(order.status) ? 'is-overdue' : ''}>{displayDate(order.dueDate, true)}</strong><small>{order.dueDate === today ? 'Due today' : order.dueDate < today && !['Delivered', 'Cancelled'].includes(order.status) ? 'Overdue' : 'Scheduled'}</small></div>
        <div className="co-order-rider">{route ? <><strong>{rider?.name ?? 'Assigned rider'}</strong><CrmRiderBadge task={route} /></> : <><CrmBadge status={order.processingStatus === 'confirmed' ? 'Accepted' : order.status} /><small>{order.mode === 'Branch drop-off' ? 'At branch' : 'Rider unassigned'}</small></>}</div>
        <div className="co-order-total"><small className="co-mobile-label">{balance ? 'Balance' : 'Total'}</small><strong>{money(balance ? orderDue(order) : order.total)}</strong></div>
        <div className="co-order-actions"><button type="button" className="co-view" onClick={() => onView(order.id)} aria-label={`View order ${order.id}`}>View</button></div>
      </article>
    })}
    <OverviewPagination page={page} pages={pages} size={pageSize} total={rows.length} onPage={setPage} />
  </div>
}

function ReceiptList({ payments, onView }: { payments: Payment[]; onView: (id: string) => void }) {
  const admin = useAdmin(), [requestedPage, setPage] = useState(1)
  const pages = Math.max(1, Math.ceil(payments.length / 5)), page = Math.min(requestedPage, pages)
  if (!payments.length) return <div className="co-empty"><span><Icon name="wallet" size={26} /></span><h3>No collections in this period</h3><p>Choose a different date range to see receipts.</p></div>
  return <><div className="co-receipt-list">{payments.slice((page - 1) * 5, page * 5).map(payment => {
    const order = admin.state.orders.find(row => row.backendId === payment.orderId || row.id === payment.orderId)
    return <article className="co-receipt" key={payment.id}><div><strong>{order?.snapshot.customer ?? payment.orderId}</strong><small>{payment.id} · {payment.orderId}</small></div><div><strong>{payment.method}</strong><small>{displayDate(payment.createdAt, true)}</small></div><strong>{money(payment.amount)}</strong><button type="button" className="co-view" disabled={!order} onClick={() => onView(payment.orderId)} aria-label={`View order for receipt ${payment.id}`}>View</button></article>
  })}</div><OverviewPagination page={page} pages={pages} size={5} total={payments.length} onPage={setPage} /></>
}

function OverviewPagination({ page, pages, size, total, onPage }: { page: number; pages: number; size: number; total: number; onPage: (page: number) => void }) {
  return <footer className="co-pagination"><span aria-live="polite">{(page - 1) * size + 1}–{Math.min(page * size, total)} of {total}</span><div><button type="button" disabled={page === 1} aria-label="Previous overview page" onClick={() => onPage(page - 1)}><Icon name="chevron" size={16} className="co-previous" /></button><span>{page} / {pages}</span><button type="button" disabled={page === pages} aria-label="Next overview page" onClick={() => onPage(page + 1)}><Icon name="chevron" size={16} /></button></div></footer>
}
