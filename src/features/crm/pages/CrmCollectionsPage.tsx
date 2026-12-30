import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { displayDate, money } from '@/utils/date'
import type { AdminOrder, DeliveryTask } from '@/types/admin'
import { useCrm } from '../context/CrmContext'
import { inPeriod, matchesSearch } from '../utils/filters'
import { CrmPanel, CrmBadge, CrmTable, CrmSkeletonBar } from '../components/CrmPrimitives'
import { useCrmAccess } from '../access/CrmAccessContext'
import { Dialog } from '../components/CrmDialog'
import { getSupabaseClient } from '@/lib/supabase/client'
import { confirmCrmRiderCashReceived, readCrmCollectionReceipts, type CrmCollectionReceipt } from './crmCollectionsRepository'
import { CrmCollectionsPaymentDialog } from './CrmCollectionsPaymentDialog'
import '../styles/crm-operations-cards.css'

type View = 'collections' | 'cash'

export function CrmCollectionsPage() {
  const [tab, setTab] = useState<View>('collections')
  const admin = useAdmin(), crm = useCrm(), access = useCrmAccess()
  const [receipts, setReceipts] = useState<CrmCollectionReceipt[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const generation = useRef(0)

  const refreshReceipts = useCallback(async () => {
    const current = ++generation.current
    setLoading(true)
    try {
      const rows = await readCrmCollectionReceipts(crm.from, crm.date)
      if (current !== generation.current) return false
      setReceipts(rows)
      setError('')
      return true
    } catch (problem) {
      if (current !== generation.current) return false
      setError(problem instanceof Error ? problem.message : 'Unable to load branch-authorized Supabase receipts.')
      return false
    } finally {
      if (current === generation.current) setLoading(false)
    }
  }, [crm.from, crm.date])

  useEffect(() => {
    let active = true
    let timer: number | undefined
    const requestRefresh = () => {
      if (!active) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => { if (active) void refreshReceipts() }, 120)
    }
    void refreshReceipts()
    const client = getSupabaseClient()
    const channel = client.channel(`crm-collections-updates:${access.profile}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_order_live_updates' }, requestRefresh)
      .subscribe(status => { if (status === 'SUBSCRIBED') requestRefresh() })
    const fallback = window.setInterval(() => { if (document.visibilityState === 'visible') requestRefresh() }, 30000)
    const visibility = () => { if (document.visibilityState === 'visible') requestRefresh() }
    document.addEventListener('visibilitychange', visibility)
    return () => {
      active = false
      generation.current += 1
      window.clearTimeout(timer)
      window.clearInterval(fallback)
      document.removeEventListener('visibilitychange', visibility)
      void client.removeChannel(channel)
    }
  }, [access.profile, refreshReceipts])

  const scopedReceipts = receipts.filter(payment =>
    (admin.branchId === 'all' || payment.branchId === admin.branchId) && inPeriod(payment.createdAt, crm.from, crm.date))
  const refreshCollections = async () => {
    await Promise.all([refreshReceipts(), admin.refreshOrders({ silent: true })])
  }

  return <>
    <div className="crm-queue-tools"><div className="crm-tabs" role="group" aria-label="Branch collections">
      <button type="button" aria-pressed={tab === 'collections'} onClick={() => setTab('collections')}>Collections</button>
      <button type="button" aria-pressed={tab === 'cash'} onClick={() => setTab('cash')}>Rider cash settlement</button>
    </div><button type="button" className="crm-button crm-button-light" disabled={loading || admin.ordersLoading} onClick={() => void refreshCollections()}>Refresh</button></div>
    {tab === 'cash'
      ? <RiderCashSettlement receipts={scopedReceipts} loading={loading} error={error} onRefresh={refreshReceipts} />
      : <CollectionsDesk receipts={scopedReceipts} loading={loading} error={error} onRefresh={refreshReceipts} />}
  </>
}

function CollectionsDesk({ receipts, loading, error, onRefresh }: {
  receipts: CrmCollectionReceipt[]
  loading: boolean
  error: string
  onRefresh: () => Promise<boolean>
}) {
  const admin = useAdmin(), crm = useCrm(), access = useCrmAccess()
  const [mode, setMode] = useState<'pending' | 'receipts'>('pending')
  const [selected, setSelected] = useState<string | null>(null)
  const [method, setMethod] = useState('all')
  const orders = admin.state.orders.filter(order =>
    orderDue(order) > 0 && (admin.branchId === 'all' || order.branchId === admin.branchId) &&
    inPeriod(order.createdAt, crm.from, crm.date) &&
    matchesSearch(crm.search, order.id, order.backendId ?? '', order.snapshot.customer, order.snapshot.phone, order.snapshot.branch, order.serviceName))
    .sort((a, b) => orderDue(b) - orderDue(a))
  const orderByBackendId = new Map(admin.state.orders.flatMap(row => row.backendId ? [[row.backendId, row] as const] : []))
  const orderFor = (payment: CrmCollectionReceipt) => orderByBackendId.get(payment.orderId) ?? admin.state.orders.find(row => row.id === payment.orderId)
  const filteredReceipts = receipts.filter(payment =>
    payment.status === 'Succeeded' && payment.purpose === 'Order' &&
    (method === 'all' || method === payment.method) &&
    matchesSearch(crm.search, payment.id, payment.orderId, payment.reference, payment.method, payment.collectionSource,
      orderFor(payment)?.snapshot.customer ?? '', orderFor(payment)?.snapshot.phone ?? '',
      orderFor(payment)?.snapshot.branch ?? '', orderFor(payment)?.serviceName ?? '',
      admin.state.agents.find(agent => agent.id === payment.collectedBy)?.name ?? ''))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
  const riderCash = receipts.filter(row => row.collectionSource === 'rider' && row.method === 'Cash')
  const confirmedRiderCash = riderCash.filter(row => !!row.reconciledAt)
  const order = admin.state.orders.find(row => row.id === selected)
  const refreshCollectionData = async () => {
    const [receiptsRefreshed, ordersRefreshed] = await Promise.all([
      onRefresh(), admin.refreshOrders({ silent: true }),
    ])
    return receiptsRefreshed && ordersRefreshed
  }

  return <>
    <div className="crm-collection-summary">
      <div><span>Pending collections</span><strong>{admin.ordersLoading ? <CrmSkeletonBar /> : admin.ordersError ? '—' : money(orders.reduce((sum, row) => sum + orderDue(row), 0))}</strong><small>{admin.ordersLoading ? '' : `${orders.length} orders created in the selected IST period`}</small></div>
      <div><span>Receipts recorded</span><strong>{loading ? <CrmSkeletonBar /> : error ? '—' : money(filteredReceipts.filter(row => row.method !== 'Wallet').reduce((sum, row) => sum + row.amount, 0))}</strong><small>Successful order receipts{method !== 'all' ? ` · ${method}` : ''}</small></div>
      <div><span>Rider cash confirmed</span><strong>{loading ? <CrmSkeletonBar /> : error ? '—' : money(confirmedRiderCash.reduce((sum, row) => sum + row.amount, 0))}</strong><small>{confirmedRiderCash.length} existing rider receipts confirmed · no duplicate payment</small></div>
    </div>
    <CrmPanel title="Collections desk" subtitle="Branch-authorized balances and receipt history from Supabase. Order balances follow the order date; receipts follow their payment date.">
      <div className="crm-queue-tools">
        <div className="crm-tabs" role="group" aria-label="Collection view">
          <button type="button" aria-pressed={mode === 'pending'} onClick={() => setMode('pending')}>Pending balances</button>
          <button type="button" aria-pressed={mode === 'receipts'} onClick={() => setMode('receipts')}>Receipt history</button>
        </div>
        {mode === 'receipts' && <label className="crm-sort"><span className="sr-only">Receipt payment method</span><select value={method} onChange={event => setMethod(event.target.value)}><option value="all">All methods</option>{['Cash', 'UPI', 'Card', 'Bank transfer', 'Wallet'].map(value => <option key={value}>{value}</option>)}</select></label>}
      </div>
      {admin.ordersError && <p className="crm-error" role="alert">{admin.ordersError}</p>}

      {error && <p className="crm-error" role="alert">{error}</p>}

      {mode === 'pending' ? <CrmTable<AdminOrder> key={`due-${crm.search}-${crm.from}-${crm.date}-${admin.branchId}`} label="CRM pending collections" rows={orders} loading={admin.ordersLoading && !admin.ordersError} columns={[
        { key: 'order', label: 'Order', render: row => <span className="crm-cell-stack"><strong>{row.id}</strong><small>{row.snapshot.branch}</small></span> },
        { key: 'customer', label: 'Customer', render: row => <span className="crm-cell-stack"><strong>{row.snapshot.customer}</strong><small>{row.snapshot.phone}</small></span> },
        { key: 'total', label: 'Order total', render: row => money(row.total) },
        { key: 'paid', label: 'Paid', render: row => <strong className="crm-amount">{money(row.paid)}</strong> },
        { key: 'due', label: 'Balance due', render: row => <strong className="crm-amount has-due">{money(orderDue(row))}</strong> },
        { key: 'status', label: 'Order status', render: row => <CrmBadge status={row.status} /> },
        { key: 'action', label: 'Action', render: row => access.can('payments', 'manage', row.branchId) && <button type="button" className="crm-text-button" onClick={() => setSelected(row.id)}>Record collection</button> },
      ]} /> : <CrmTable<CrmCollectionReceipt> key={`receipts-${method}-${crm.search}-${crm.from}-${crm.date}-${admin.branchId}`} label="CRM receipt history" rows={filteredReceipts} loading={loading && !error} columns={[
        { key: 'receipt', label: 'Receipt', render: row => <span className="crm-cell-stack"><strong>{row.id}</strong><small>{displayDate(row.createdAt)}</small></span> },
        { key: 'order', label: 'Order / customer', render: row => <span className="crm-cell-stack"><strong>{orderFor(row)?.id ?? row.orderId}</strong><small>{orderFor(row)?.snapshot.customer ?? admin.state.customers.find(customer => customer.id === row.customerId)?.name ?? 'Customer'}</small></span> },
        { key: 'method', label: 'Method', render: row => row.method },
        { key: 'amount', label: 'Amount', render: row => <strong className="crm-amount">{money(row.amount)}</strong> },
        { key: 'rider', label: 'Collected by', render: row => {
          if (row.collectionSource !== 'rider') return row.collectionSource === 'counter' ? 'Counter' : row.collectionSource
          const rider = admin.state.agents.find(agent => agent.id === row.collectedBy)
          const route = findRoute(admin.state.deliveries, row.fulfillmentId)
          return <span className="crm-cell-stack"><strong>{rider?.name ?? route?.riderName ?? row.collectedBy ?? 'Rider'}</strong><small>{route?.id ?? 'Delivery'}</small></span>
        } },
        { key: 'reference', label: 'Reference', render: row => row.reference || '—' },
        { key: 'reconciled', label: 'Cash status', render: row => row.collectionSource === 'rider' && row.method === 'Cash'
          ? <span className={`crm-ops-status ${row.reconciledAt ? 'is-reconciled' : 'is-pending'}`}>{row.reconciledAt ? 'Cash received' : 'Awaiting branch confirmation'}</span>
          : '—' },
      ]} />}
    </CrmPanel>
    {order && <CrmCollectionsPaymentDialog order={order} onClose={() => setSelected(null)} onSaved={refreshCollectionData} />}
  </>
}

function RiderCashSettlement({ receipts, loading, error, onRefresh }: {
  receipts: CrmCollectionReceipt[]
  loading: boolean
  error: string
  onRefresh: () => Promise<boolean>
}) {
  const admin = useAdmin(), crm = useCrm(), access = useCrmAccess()
  const [selected, setSelected] = useState<CrmCollectionReceipt | null>(null)
  const orderForReceipt = (receipt: CrmCollectionReceipt) => admin.state.orders.find(order => order.backendId === receipt.orderId || order.id === receipt.orderId)
  const rows = receipts.filter(receipt => receipt.collectionSource === 'rider' && receipt.method === 'Cash')
    .filter(receipt => {
      const order = orderForReceipt(receipt)
      const rider = admin.state.agents.find(agent => agent.id === receipt.collectedBy)
      const route = findRoute(admin.state.deliveries, receipt.fulfillmentId)
      return matchesSearch(crm.search, receipt.id, receipt.orderId, order?.id ?? '', receipt.reference,
        order?.snapshot.customer ?? '', order?.snapshot.phone ?? '', order?.snapshot.branch ?? '',
        rider?.name ?? route?.riderName ?? '', route?.id ?? '')
    })
  const pending = rows.filter(receipt => !receipt.reconciledAt)
  const totalPending = pending.reduce((sum, receipt) => sum + receipt.amount, 0)
  return <>
    <div className="crm-collection-summary">
      <div><span>Unconfirmed rider cash</span><strong>{loading ? <CrmSkeletonBar /> : error ? '—' : money(totalPending)}</strong><small>{pending.length} successful rider cash receipts in the selected IST period</small></div>
      <div><span>Confirmed cash</span><strong>{loading ? <CrmSkeletonBar /> : error ? '—' : money(rows.filter(row => row.reconciledAt).reduce((sum, row) => sum + row.amount, 0))}</strong><small>Existing payment records marked received</small></div>
      <div><span>Settlement rule</span><strong>Confirm receipt</strong><small>Cash confirmation updates the existing receipt; it never creates another payment.</small></div>
    </div>
    <CrmPanel title="Rider cash settlement" subtitle="Confirm successful rider cash receipts after delivery. Branch permissions and the existing Supabase reconciliation RPC enforce the final check.">
      {error && <p className="crm-error" role="alert">{error}</p>}

      <CrmTable<CrmCollectionReceipt> key={`cash-${crm.search}-${crm.from}-${crm.date}-${admin.branchId}`} rows={rows} loading={loading && !error} label="Branch rider cash receipts" columns={[
        { key: 'rider', label: 'Rider / branch', render: row => {
          const rider = admin.state.agents.find(agent => agent.id === row.collectedBy)
          const order = orderForReceipt(row)
          return <span className="crm-cell-stack"><strong>{rider?.name ?? row.collectedBy ?? 'Rider'}</strong><small>{order?.snapshot.branch ?? 'Assigned branch'}</small></span>
        } },
        { key: 'order', label: 'Order / customer', render: row => {
          const order = orderForReceipt(row)
          return <span className="crm-cell-stack"><strong>{order?.id ?? row.orderId}</strong><small>{order?.snapshot.customer ?? 'Customer'}</small></span>
        } },
        { key: 'date', label: 'Receipt date', render: row => displayDate(row.createdAt) },
        { key: 'amount', label: 'Cash amount', render: row => <strong className="crm-amount">{money(row.amount)}</strong> },
        { key: 'route', label: 'Delivery', render: row => {
          const route = findRoute(admin.state.deliveries, row.fulfillmentId)
          return <span className="crm-cell-stack"><strong>{route?.id ?? 'Delivery assignment'}</strong><small>{route?.status ?? 'Delivery history'}</small></span>
        } },
        { key: 'status', label: 'Settlement status', render: row => <span className={`crm-ops-status ${row.reconciledAt ? 'is-reconciled' : 'is-pending'}`}>{row.reconciledAt ? `Received · ${displayDate(row.reconciledAt)}` : 'Awaiting cash confirmation'}</span> },
        { key: 'action', label: 'Action', render: row => {
          const route = findRoute(admin.state.deliveries, row.fulfillmentId)
          const order = orderForReceipt(row)
          const delivered = (route?.kind === 'Delivery' && (route.status === 'Completed' || route.remoteStatus === 'completed')) || order?.status === 'Delivered' || order?.processingStatus === 'delivered'
          const canReconcile = access.can('payments', 'reconcile', row.branchId) && access.canBranch(row.branchId)
          return row.reconciledAt ? 'Confirmed' : delivered && canReconcile && row.collectedBy !== access.profile
            ? <button type="button" className="crm-text-button" onClick={() => setSelected(row)}>Confirm Cash Received</button>
            : delivered && row.collectedBy === access.profile ? 'Collected by you' : delivered ? 'Payments reconciliation permission required' : 'Available after delivery'
        } },
      ]} />
    </CrmPanel>
    {selected && <ConfirmCashReceivedDialog receipt={selected} orderLabel={orderForReceipt(selected)?.id ?? selected.orderId} onClose={() => setSelected(null)} onConfirm={async reason => {
      await confirmCrmRiderCashReceived({ receipt: selected, reason, requestId: crypto.randomUUID() })
      const refreshed = await onRefresh()
      admin.notify(refreshed ? 'Cash received confirmed. The existing payment receipt was updated.' : 'Cash received confirmed. Receipt history is refreshing.')
      setSelected(null)
    }} />}
  </>
}

function ConfirmCashReceivedDialog({ receipt, orderLabel, onClose, onConfirm }: {
  receipt: CrmCollectionReceipt
  orderLabel: string
  onClose: () => void
  onConfirm: (reason: string) => Promise<void>
}) {
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving) return
    if (reason.trim().length < 5 || reason.trim().length > 500) { setError('Enter a confirmation note of 5–500 characters.'); return }
    setSaving(true); setError('')
    try { await onConfirm(reason.trim()) }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to confirm cash received. Refresh and try again.') }
    finally { setSaving(false) }
  }
  return <Dialog title="Confirm cash received" className="crm-dialog" onClose={onClose}>
    <form className="crm-form" onSubmit={event => void submit(event)}>
      <p>{orderLabel} · {money(receipt.amount)} · {displayDate(receipt.createdAt)}</p>
      <p>This confirms the rider’s existing cash receipt after delivery. It does not record another payment or change the order balance.</p>
      <label>Confirmation note<textarea required minLength={5} maxLength={500} value={reason} disabled={saving} onChange={event => setReason(event.target.value)} placeholder="Cash received at the branch" /></label>
      {error && <p className="crm-error" role="alert">{error}</p>}
      <div className="crm-dialog-actions"><button type="button" className="crm-button crm-button-light" disabled={saving} onClick={onClose}>Cancel</button><button type="submit" className="crm-button" disabled={saving}>{saving ? 'Confirming…' : 'Confirm Cash Received'}</button></div>
    </form>
  </Dialog>
}

function findRoute(routes: DeliveryTask[], fulfillmentId: string | null) {
  if (!fulfillmentId) return undefined
  return routes.find(route => route.backendId === fulfillmentId || route.id === fulfillmentId) as (DeliveryTask & { remoteStatus?: string; riderName?: string }) | undefined
}
