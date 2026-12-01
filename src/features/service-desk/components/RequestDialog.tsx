import { useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { DetailList, Field, StatusBadge } from '@/components/admin/Primitives'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useManagement } from '@/features/management/context/ManagementContext'
import { text } from '@/features/management/types'
import { useServiceDesk } from '../context/ServiceDeskContext'
import { queues, type DeskRecord } from '../types'
import { displayDate } from '@/utils/date'
export function RequestDialog({ record, onClose }: { record: DeskRecord; onClose: () => void }) {
  const desk = useServiceDesk(), admin = useAdmin(), management = useManagement()
  const options = queues[record.queue].states.slice(1), terminal = ['Resolved', 'Responded', 'Earned', 'Rejected', 'Acknowledged', 'Declined', 'Approved'].includes(record.status)
  const [status, setStatus] = useState<string>(options[0] ?? ''), [note, setNote] = useState(''), [owner, setOwner] = useState(''), [error, setError] = useState('')
  function submit(event: FormEvent) {
    event.preventDefault()
    const result = desk.decide(record.id, status, note, owner)
    if (result) setError(result); else onClose()
  }
  return <Dialog title={`${record.id} · ${queues[record.queue].title}`} onClose={onClose} className="admin-dialog">
    <form className="admin-dialog-body" onSubmit={submit}>
      <StatusBadge status={record.status} />
      <DetailList items={[[record.queue === 'kyc' || record.queue === 'advances' ? 'Staff member' : 'Customer', <Link key="person" to={`/${record.queue === 'kyc' || record.queue === 'advances' ? 'staff' : 'customers'}/${record.personId}`} onClick={onClose}>{record.person}</Link>], ['Branch', admin.state.branches.find(row => row.id === record.branchId)?.name ?? record.branchId], ['Subject', record.subject], ...(record.orderId ? [['Order', <Link key="order" to={`/orders/${record.orderId}`} onClick={onClose}>{record.orderId}</Link>] as [string, ReactNode]] : []), ...record.facts]} />
      <p className="desk-request-detail">{record.detail}</p>
      {record.history.length > 0 && <ol className="ops-timeline">{record.history.map((event, index) => <li key={index}><span /><div><strong>{event.status} · {event.actor}</strong><p>{event.note}</p><small>{displayDate(event.at)}</small></div></li>)}</ol>}
      {!terminal && <>
        {record.queue === 'support' && <Field label="Assign to branch staff"><select required value={owner} onChange={event => setOwner(event.target.value)}><option value="">Choose an owner</option>{management.state.records.staff.filter(row => text(row, 'branchId') === record.branchId && text(row, 'status') === 'Active').map(row => <option key={row.id} value={row.id}>{text(row, 'name')}</option>)}</select></Field>}
        <Field label="Review decision"><select value={status} onChange={event => setStatus(event.target.value)}>{options.map(value => <option key={value}>{value}</option>)}</select></Field>
        <Field label={record.queue === 'reviews' ? 'Response note · demo only, not sent' : 'Decision / resolution note'}><textarea required minLength={5} maxLength={1000} value={note} onChange={event => setNote(event.target.value)} /></Field>
        {record.queue === 'referrals' && <p className="admin-callout">Approving credits this demo customer’s wallet once and records a linked ledger adjustment.</p>}
      </>}
      {error && <p className="admin-form-error" role="alert">{error}</p>}
      <div className="admin-form-actions"><Button variant="secondary" onClick={onClose}>{terminal ? 'Close' : 'Cancel'}</Button>{!terminal && <Button type="submit">Save demo decision</Button>}</div>
    </form>
  </Dialog>
}
