import { useEffect, useState, type ReactNode } from 'react'
import { Dialog } from '../../components/CrmDialog'
import { Link } from 'react-router-dom'
import { Icon, type IconName } from '@/components/ui/Icon'
import type { AdminOrder, DeliveryTask } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { displayDate, money } from '@/utils/date'
import { CrmBadge } from '../../components/CrmPrimitives'
import { CrmRiderCollections } from '../../components/CrmRiderCollections'
import { useCrmOperations } from '../../operations/context/CrmOperationsProvider'
import { useCrmRiders } from '../CrmRiderProvider'
import { CrmRiderBadge } from '../CrmRiderBadge'
import { getSupabaseClient } from '@/lib/supabase/client'
import { assignmentTime, completionTime } from './CrmAssignmentDetails'
import { isActiveCrmOrder } from '../../orders/data/useCrmOrderLive'
import './crm-assignment-essentials.css'

function Heading({ icon, tone, children }: { icon: IconName; tone: string; children: ReactNode }) {
  return <h3><span className={`crm-field-icon is-${tone}`}><Icon name={icon} size={17} /></span>{children}</h3>
}
export function CrmAssignmentEssentials({ order, task, children, showBranchPhoto = false }: { order: AdminOrder | undefined; task?: DeliveryTask & { branchPhotoId?: string | null }; children: ReactNode; showBranchPhoto?: boolean }) {
  const [photo, setPhoto] = useState(false)
  const [remoteProof, setRemoteProof] = useState<{ id: string; dataUrl: string; name: string; addedAt: string }>()
  const [remoteEvidence, setRemoteEvidence] = useState<{ attachmentId: string; name: string; addedAt: string }>()
  const [loadingPhoto, setLoadingPhoto] = useState(false)
  const admin = useAdmin(), operations = useCrmOperations(), riders = useCrmRiders()
  const rider = admin.state.agents.find(agent => agent.id === task?.agentId), response = task ? riders.responses[task.id] : undefined, route = task ? riders.routes[task.id] : undefined
  const proof = task?.backendId ? (remoteProof?.id === task.id ? remoteProof : undefined) : task ? operations.proofs[task.id] : undefined
  const recipient = order ? operations.orderAddresses[order.id] : undefined, booking = order ? riders.bookings[order.id] : undefined
  const replacement = admin.state.deliveries.find(row => row.id === (response?.replacementId ?? route?.rescheduled?.replacementId))
  const replacementRider = admin.state.agents.find(agent => agent.id === replacement?.agentId)
  const pickup = task ? task.kind === 'Pickup' : order?.status === 'Pending', handover = task?.handover, completedAt = task?.status === 'Completed' ? completionTime(task) : undefined
  const pickupAddress = pickup ? order?.snapshot.address : order?.snapshot.branchAddress, dropAddress = pickup ? order?.snapshot.branchAddress : order?.snapshot.address
  const history = [...(task?.history ?? order?.history ?? []), ...(route?.events ?? [])].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime())
  const notes = [...new Set([order?.notes, task?.notes].map(note => note?.trim()).filter((note): note is string => !!note && note !== handover?.notes))]
  const hasHandover = !!(handover || proof || remoteEvidence || task?.branchReceivedAt || completedAt)
  const showBooking = booking && (!task || booking.date !== task.date || booking.time !== route?.time)
  const evidenceLabel = pickup ? 'pickup' : 'delivery'
  useEffect(() => {
    let active = true
    if (!task?.backendId || pickup) { setRemoteEvidence(undefined); return () => { active = false } }
    void getSupabaseClient().from('order_attachments')
      .select('id,original_filename,captured_at')
      .eq('fulfillment_id', task.backendId).eq('purpose', 'order_evidence').eq('source', 'camera').eq('status', 'approved')
      .order('captured_at', { ascending: false }).limit(1).maybeSingle()
      .then(({ data }) => {
        if (active && data?.id) setRemoteEvidence({ attachmentId: data.id, name: data.original_filename, addedAt: data.captured_at ?? '' })
      })
    return () => { active = false }
  }, [pickup, task?.backendId])
  const livePhoto = task?.backendId && ((pickup ? !!handover : !!remoteEvidence) || (showBranchPhoto && !!task.branchPhotoId))
  async function openPhoto() {
    if (!task?.backendId) { setPhoto(true); return }
    if (loadingPhoto) return
    setLoadingPhoto(true)
    try {
      const client = getSupabaseClient()
      const { data: fulfillment, error: routeError } = await client.from('order_fulfillments')
        .select('confirmation_snapshot').eq('id', task.backendId).single()
      if (routeError) throw routeError
      const snapshot = fulfillment?.confirmation_snapshot
      const evidenceId = remoteEvidence?.attachmentId ?? (snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot)
        ? (pickup ? snapshot.branch_evidence_attachment_id ?? snapshot.evidence_attachment_id : snapshot.evidence_attachment_id) : null)
      if (typeof evidenceId !== 'string') throw new Error(`${evidenceLabel[0]!.toUpperCase()}${evidenceLabel.slice(1)} photo unavailable`)
      const { data: evidence, error: evidenceError } = await client.from('order_attachments')
        .select('storage_path,original_filename,captured_at').eq('id', evidenceId)
        .eq('fulfillment_id', task.backendId).eq('purpose', pickup ? 'pickup_photo' : 'order_evidence').eq('status', 'approved').single()
      if (evidenceError || !evidence) throw evidenceError ?? new Error(`${evidenceLabel[0]!.toUpperCase()}${evidenceLabel.slice(1)} photo unavailable`)
      const { data, error } = await client.storage.from('order-evidence').createSignedUrl(evidence.storage_path, 60)
      if (error || !data) throw error ?? new Error(`${evidenceLabel[0]!.toUpperCase()}${evidenceLabel.slice(1)} photo unavailable`)
      setRemoteProof({ id: task.id, dataUrl: data.signedUrl, name: evidence.original_filename, addedAt: evidence.captured_at ?? '' })
      setPhoto(true)
    } catch {
      admin.notify(`Unable to open the verified ${evidenceLabel} photo.`)
    } finally {
      setLoadingPhoto(false)
    }
  }
  return <div className={`crm-assignments-detail crm-assignment-essentials ${hasHandover ? '' : 'without-handover'}`}>
    <div className="crm-assignments-detail-grid">
      <section><Heading icon="receipt" tone="blue">Order & customer</Heading><dl>
        {(order?.id || task?.orderId) && <div><dt>Order</dt><dd><span>{order?.id ?? task?.orderId}</span>{order?.status && <CrmBadge status={order.status} />}</dd></div>}
        {order?.snapshot.customer && <div><dt>Customer</dt><dd>{order.snapshot.customer}{order.snapshot.phone && <a className="crm-essential-contact" href={`tel:${order.snapshot.phone.replace(/[^+\d]/g, '')}`}>{order.snapshot.phone}</a>}</dd></div>}
        {order?.snapshot.branch && <div><dt>Branch</dt><dd>{order.snapshot.branch}</dd></div>}
        {showBooking && <div><dt>Requested booking</dt><dd>{displayDate(booking.date)} · {booking.time} IST</dd></div>}
        {order?.dueDate && <div><dt>Order due</dt><dd>{displayDate(order.dueDate)}</dd></div>}
      </dl></section>
      <section><Heading icon="truck" tone="purple">Rider & route</Heading><dl>
        {rider && <div><dt>Rider</dt><dd>{rider.name}{rider.phone && <a className="crm-essential-contact" href={`tel:${rider.phone.replace(/[^+\d]/g, '')}`}>{rider.phone}</a>}</dd></div>}
        {task && <div><dt>{task.kind} route</dt><dd><CrmRiderBadge task={task} /><span>{displayDate(task.date)} · {route?.time ? `${route.time} IST` : task.window}</span></dd></div>}
        {pickupAddress && <div><dt>Pickup</dt><dd>{pickupAddress}</dd></div>}
        {dropAddress && <div><dt>Drop</dt><dd>{dropAddress}</dd></div>}
        {recipient && (recipient.recipient !== order?.snapshot.customer || recipient.phone !== order?.snapshot.phone) && <div><dt>Recipient</dt><dd>{recipient.recipient}<a className="crm-essential-contact" href={`tel:${recipient.phone.replace(/[^+\d]/g, '')}`}>{recipient.phone}</a></dd></div>}
        {response?.status === 'Accepted' && <div><dt>Accepted</dt><dd>{assignmentTime(response.at)}</dd></div>}
        {route?.arrivedAt && <div><dt>Arrived</dt><dd>{assignmentTime(route.arrivedAt)}</dd></div>}
      </dl>
      {response?.status === 'Rejected' && <div className="crm-essential-notice is-rejected"><strong>Rejected · {assignmentTime(response.at)}</strong><p>{response.reason}</p></div>}
      {route?.rescheduled && <div className="crm-essential-notice is-rescheduled"><strong>Rescheduled · {displayDate(route.rescheduled.date)} · {route.rescheduled.time} IST</strong><p>{route.rescheduled.reason}</p></div>}
      {replacement && <div className="crm-essential-notice"><strong>Reassigned{replacementRider ? ` to ${replacementRider.name}` : ''}</strong><p>{displayDate(replacement.date)} · {replacement.window}</p></div>}
      </section>
      {hasHandover && <section><Heading icon="checkCircle" tone="green">Handover</Heading><dl>
        {handover?.verifiedAt && <div><dt>Confirmed</dt><dd>{assignmentTime(handover.verifiedAt)}{handover.actor && <small>{handover.actor}</small>}</dd></div>}
        {handover && pickup && <div><dt>Collected</dt><dd>{handover.garments} garments · {handover.bags} bags</dd></div>}
        {task?.branchReceivedAt && <div><dt>Branch received</dt><dd>{assignmentTime(task.branchReceivedAt)}</dd></div>}
        {completedAt && (!pickup || !task?.branchReceivedAt) && <div><dt>Completed</dt><dd>{assignmentTime(completedAt)}</dd></div>}
        {handover?.notes?.trim() && <div><dt>Handover note</dt><dd>{handover.notes}</dd></div>}
        {!proof && handover?.photo && <div><dt>Photo reference</dt><dd>{handover.photo}<small>Filename reference</small></dd></div>}
      </dl>{(livePhoto || proof) && <button type="button" className="crm-text-button" disabled={loadingPhoto} onClick={() => void openPhoto()}><Icon name="eye" size={15} />View {evidenceLabel} photo</button>}{photo && proof && <Dialog title={`${evidenceLabel[0]!.toUpperCase()}${evidenceLabel.slice(1)} photo`} className="crm-proof-dialog" onClose={() => setPhoto(false)}><figure className="crm-proof-preview"><img src={proof.dataUrl} alt={`${evidenceLabel[0]!.toUpperCase()}${evidenceLabel.slice(1)} photo for ${task?.orderId}`} /><figcaption>{proof.name} · Added {assignmentTime(proof.addedAt)}</figcaption></figure></Dialog>}</section>}
    </div>
    {order && <CrmRiderCollections readOnly compact order={order} {...(task ? { routeId: task.id } : {})} />}
    <div className="crm-essential-more">
      {!!order?.lines.length && <details name="crm-assignment-extra"><summary><Icon name="layers" size={15} />Service items · {order.lines.length}</summary><ul>{order.lines.map(line => <li key={line.itemId}><strong>{line.name}</strong><span>{line.quantity} {line.unit} · {money(line.amount)}</span></li>)}</ul></details>}
      {notes.length > 0 && <details name="crm-assignment-extra"><summary><Icon name="info" size={15} />Instructions</summary>{notes.map(note => <p key={note}>{note}</p>)}</details>}
      {history.length > 0 && <details name="crm-assignment-extra"><summary><Icon name="clock" size={15} />Activity · {history.length}</summary><ol>{history.map(event => <li key={event.id}><strong>{event.title}</strong><small>{assignmentTime(event.at)}{event.actor ? ` · ${event.actor}` : ''}</small>{event.detail && <p>{event.detail}</p>}</li>)}</ol></details>}
    </div>
    <div className="crm-assignments-actions">{order && isActiveCrmOrder(order) && <Link className="crm-text-button" to={`/crm/tracking/${encodeURIComponent(order.id)}`}>Open tracking</Link>}{children}</div>
  </div>
}
