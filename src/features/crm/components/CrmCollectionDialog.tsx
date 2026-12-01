import { useCrmAccess } from '../access/CrmAccessContext'
import { useRef, useState, type FormEvent } from 'react'
import type { AdminOrder, PaymentMethod } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { Dialog } from '@/components/ui/Dialog'
import { makeId, money } from '@/utils/date'
import { useCrmOperations } from '../operations/context/CrmOperationsProvider'
import '../styles/crm-operations-cards.css'
export function CrmCollectionDialog({ order, onClose, routeId }: { order: AdminOrder; onClose: () => void; routeId?: string }) {
  const access = useCrmAccess(), admin = useAdmin(), operations = useCrmOperations(), submitted = useRef(false)
  const routes = admin.state.deliveries.filter(row => row.orderId === order.id && ['On route', 'Completed'].includes(row.status))
  const [id] = useState(() => makeId('CRM-PAY')), [amount, setAmount] = useState(String(orderDue(order))), [method, setMethod] = useState<PaymentMethod>('Cash'), [reference, setReference] = useState(''), [selectedRoute, setSelectedRoute] = useState(routeId ?? ''), [error, setError] = useState('')
  const totals = operations.totals(order)
  function submit(event: FormEvent) {
    event.preventDefault(); if (submitted.current) return; submitted.current = true
    const result = operations.collect({ id, orderId: order.id, amount: Number(amount), method, reference, routeId: selectedRoute })
    if (result.error) { submitted.current = false; setError(result.error) } else onClose()
  }
  return <Dialog title="Record collection" onClose={onClose} className="crm-dialog"><form className="crm-form" onSubmit={submit}><p>{order.id} · {order.snapshot.customer}</p><div className="crm-financial-cards"><div><span>Paid</span><strong>{money(totals.paid)}</strong></div><div><span>Pending</span><strong>{money(totals.pending)}</strong></div><div><span>Reconciled</span><strong>{money(totals.reconciled)}</strong></div></div><div className="crm-form-grid"><label>Amount (INR)<input autoFocus type="number" required min="0.01" max={orderDue(order)} step="0.01" value={amount} onChange={event => setAmount(event.target.value)} /></label><label>Method<select value={method} onChange={event => { const method = event.target.value as PaymentMethod; setMethod(method); if (method === 'Wallet') setSelectedRoute('') }}>{(['Cash', 'UPI', 'Card', 'Bank transfer', 'Wallet'] as const).map(value => <option key={value}>{value}</option>)}</select></label></div><label>Collected by<select value={selectedRoute} disabled={method === 'Wallet'} onChange={event => setSelectedRoute(event.target.value)}><option value="">Counter / no rider</option>{routes.map(route => <option value={route.id} key={route.id}>{admin.state.agents.find(agent => agent.id === route.agentId)?.name ?? 'Rider'} · {route.kind} · {route.id}</option>)}</select></label><label>Unique receipt / transaction reference<input required maxLength={100} value={reference} onChange={event => setReference(event.target.value)} placeholder={method === 'Cash' ? 'Cash receipt number' : 'Transaction reference'} /></label><p>Reusing the same reference and payment details returns the existing receipt. This records a local demo collection; no real money moves.</p>{error && <p className="crm-error" role="alert">{error}</p>}<div className="crm-dialog-actions"><button type="button" className="crm-button crm-button-light" onClick={onClose}>Cancel</button><button type="submit" className="crm-button" disabled={!access.can('payments', 'manage')}>Confirm collection</button></div></form></Dialog>
}
