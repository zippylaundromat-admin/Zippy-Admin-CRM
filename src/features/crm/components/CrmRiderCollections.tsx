import { CollectionAllocation } from '../branch/CollectionWorkflows'
import { useState } from 'react'
import type { AdminOrder } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { Icon } from '@/components/ui/Icon'
import { money } from '@/utils/date'
import { useCrmAccess } from '../access/CrmAccessContext'
import { useCrmOperations } from '../operations/context/CrmOperationsProvider'
import { CrmCollectionDialog } from './CrmCollectionDialog'
import '../styles/crm-operations-cards.css'
export function CrmRiderCollections({ order, routeId, compact = false, readOnly = false }: { order: AdminOrder; routeId?: string; compact?: boolean; readOnly?: boolean }) {
  const admin = useAdmin(), operations = useCrmOperations(), access = useCrmAccess(), [collect, setCollect] = useState(false), [error, setError] = useState('')
  const totals = operations.totals(order, routeId), receipts = Object.values(operations.receipts).filter(row => row.orderId === order.id && row.routeId && (!routeId || row.routeId === routeId))
  const route = admin.state.deliveries.find(row => row.id === routeId)
  return <section className={`crm-reconciliation ${compact ? 'is-compact' : ''}`}>
    <div className="crm-ops-toolbar"><h3>{compact && <span className="crm-field-icon is-green"><Icon name="coins" size={17} /></span>}{compact ? `Payment · ${money(order.total)}` : 'Collections & reconciliation'}</h3>{!readOnly && totals.pending > 0 && access.can('payments', 'manage') && (!route || ['On route', 'Completed'].includes(route.status)) && <button type="button" className="crm-text-button" onClick={() => setCollect(true)}>+ Collection</button>}</div>
    <div className="crm-financial-cards"><div><span>Order paid</span><strong>{money(totals.paid)}</strong></div><div><span>Pending</span><strong>{money(totals.pending)}</strong></div><div><span>Reconciled</span><strong>{money(totals.reconciled)}</strong>{!compact && <small>Verified rider receipts</small>}</div></div>
    {compact ? totals.collected > totals.reconciled && <span className="crm-ops-status is-pending">{money(totals.collected - totals.reconciled)} rider collection to reconcile</span> : <small className="crm-ops-muted">Rider-collected {money(totals.collected)} · awaiting reconciliation {money(totals.collected - totals.reconciled)}. Paid amounts include prepayments; refunds remain in the invoice ledger.</small>}
    {(!compact || receipts.length > 0) && <details><summary>Rider receipts ({receipts.length})</summary>{receipts.length ? receipts.map(receipt => <article className="crm-rider-receipt" key={receipt.id}><div className="crm-ops-toolbar"><strong>{money(receipt.amount)} · {receipt.method}</strong><span className={`crm-ops-status ${receipt.reconciledAt ? 'is-reconciled' : 'is-pending'}`}>{receipt.reconciledAt ? 'Reconciled' : 'To reconcile'}</span></div>{(!compact || !routeId) && <p>{admin.state.agents.find(agent => agent.id === receipt.riderId)?.name ?? receipt.riderId} · {receipt.routeId}</p>}<p>{receipt.reference}{!compact && ` · ${receipt.id}`}</p><p>Collected {new Date(receipt.recordedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</p>{receipt.reconciledAt ? <p>Reconciled by {receipt.reconciledBy} · {new Date(receipt.reconciledAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</p> : !readOnly && access.can('payments', 'manage') && <button type="button" className="crm-text-button" onClick={() => setError(operations.reconcile(receipt.id) ?? '')}>Reconcile existing receipt</button>}</article>) : <p>No rider-linked collections recorded. Existing counter receipts remain in payment history.</p>}</details>}
    <CollectionAllocation order={order} />
    {error && <p className="crm-error" role="alert">{error}</p>}{collect && <CrmCollectionDialog order={order} {...(routeId ? { routeId } : {})} onClose={() => setCollect(false)} />}
  </section>
}
