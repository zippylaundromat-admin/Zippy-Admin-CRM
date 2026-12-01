import { useCrmAccess } from '../../access/CrmAccessContext'
import { useState, type FormEvent } from 'react'
import type { AdminOrder } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { Dialog } from '@/components/ui/Dialog'
import { money } from '@/utils/date'
import { useCrmOperations, type PickupProof } from '../../operations/context/CrmOperationsProvider'
import { CrmPickupProofInput } from '../../components/CrmPickupProofInput'
import { useCrmRiders } from '../../delivery/CrmRiderProvider'
export function CrmStatusDialog({ order, action, onClose }: { order: AdminOrder; action: 'advance' | 'cancel'; onClose: () => void }) {
  const access = useCrmAccess(), admin = useAdmin(), riders = useCrmRiders(), operations = useCrmOperations(), task = admin.state.deliveries.find(row => row.orderId === order.id && ['Scheduled', 'On route'].includes(row.status)), [reason, setReason] = useState(''), [bags, setBags] = useState(String(order.bagCount)), [garments, setGarments] = useState('1'), [proof, setProof] = useState<PickupProof | null>(null), [ack, setAck] = useState(false), [error, setError] = useState('')
  const stages = order.mode === 'Branch drop-off' ? ['Pending', 'In progress', 'Ready', 'Delivered'] : ['Pending', 'In progress', 'Ready', 'Out for delivery', 'Delivered'], next = stages[stages.indexOf(order.status) + 1]
  const needsArrival = action === 'advance' && task?.status === 'On route' && !task.handover && !riders.routes[task.id]?.arrivedAt
  const verifying = action === 'advance' && task?.status === 'On route' && !task.handover && !needsArrival
  const needsAck = action === 'advance' && ((task?.status === 'On route' && !!task.handover) || (!task && next === 'Delivered' && orderDue(order) > 0))
  function submit(event: FormEvent) {
    event.preventDefault()
    if ((verifying || needsAck) && !ack) { setError('Confirm the handover or outstanding balance acknowledgement.'); return }
    if (needsArrival && task) { const arrivalError = riders.arrive(task.id); if (arrivalError) setError(arrivalError); else onClose(); return }
    if (verifying && task?.kind === 'Pickup' && !proof) { setError('Choose a pickup photo and wait for its preview.'); return }
    const handover = task ? { type: 'crmCustomerHandover' as const, id: task.id, bags: Number(bags), garments: Number(garments), photo: proof?.name ?? '', notes: reason, confirmed: ack } : null
    const result = action === 'cancel' ? admin.operate({ type: 'cancelOrder', id: order.id, reason }) : !task ? admin.operate({ type: 'advance', id: order.id }) : task.status === 'Scheduled' ? admin.operate({ type: 'deliveryAction', id: task.id, action: 'start', reason: '', allowDue: false }) : !task.handover ? task.kind === 'Pickup' ? operations.confirmPickup(handover!, proof!, admin.operate) : admin.operate(handover!) : admin.operate({ type: 'deliveryAction', id: task.id, action: 'complete', reason, allowDue: ack, branchReceived: ack })
    if (result.error) setError(result.error); else onClose()
  }
  const title = action === 'cancel' ? 'Cancel this demo order?' : !task ? `Move order to ${next ?? 'next stage'}` : task.status === 'Scheduled' ? `Start ${task.kind.toLowerCase()} route` : needsArrival ? 'Mark rider as Arrived' : verifying ? 'Confirm customer handover' : task.kind === 'Pickup' ? 'Confirm branch receipt' : 'Complete delivery'
  return <Dialog title={title} className="crm-dialog" onClose={onClose}><form className="crm-form" onSubmit={submit}><p>{order.id} · {order.snapshot.customer}</p>{action === 'cancel' ? <><label>Cancellation reason<textarea required minLength={3} maxLength={300} value={reason} onChange={event => setReason(event.target.value)} /></label><p>Any active assignment is cancelled. Recorded payments remain in history and are not automatically refunded.</p></> : <>
    <p>{!task ? 'Only the next valid stage is recorded. This updates the local tracking timeline.' : `${task.id} · ${task.kind} · ${admin.state.agents.find(agent => agent.id === task.agentId)?.name ?? 'Assigned rider'}. Existing assignment progress is preserved.`}</p>
    {verifying && <>{task.kind === 'Pickup' && <><div className="crm-form-grid"><label>Bags collected<input type="number" required min={1} max={100} step={1} value={bags} onChange={event => setBags(event.target.value)} /></label><label>Garments collected<input type="number" required min={1} max={1000} step={1} value={garments} onChange={event => setGarments(event.target.value)} /></label></div><CrmPickupProofInput proof={proof} onChange={setProof} /><label>Handover notes (optional)<textarea maxLength={300} value={reason} onChange={event => setReason(event.target.value)} /></label></>}</>}
    {(verifying || needsAck) && <label className="crm-check-row"><input type="checkbox" required checked={ack} onChange={event => setAck(event.target.checked)} /><span>{verifying ? 'I confirm the garments and customer handover. This verified step cannot be undone.' : task?.kind === 'Pickup' ? `The branch has received ${task.handover?.bags ?? order.bagCount} bags. This completes pickup and starts processing.` : orderDue(order) > 0 ? `I acknowledge ${money(orderDue(order))} remains outstanding and confirm completion with dues.` : 'I confirm completion of this delivery.'}</span></label>}
  </>}{error && <p className="crm-error" role="alert">{error}</p>}<div className="crm-dialog-actions"><button type="button" className="crm-button crm-button-light" onClick={onClose}>Go back</button><button type="submit" className="crm-button" disabled={!access.can(action === 'cancel' || !task ? 'orders' : 'delivery', 'manage')}>Confirm demo update</button></div></form></Dialog>
}
