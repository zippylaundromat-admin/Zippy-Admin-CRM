import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { DetailList, Field, StatusBadge } from '@/components/admin/Primitives'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useServiceDesk } from '../context/ServiceDeskContext'
import { reviewPrivacyRequest } from '../data/serviceDeskRepository'
import { queues, type DeskRecord } from '../types'
import { displayDate } from '@/utils/date'
import { RequestOperations } from './RequestOperations'

export function RequestDialog({ record, onClose }: { record: DeskRecord; onClose: () => void }) {
  const admin = useAdmin()
  const desk = useServiceDesk()
  const [tab, setTab] = useState('details')
  const [privacyAction, setPrivacyAction] = useState<'acknowledge' | 'approve' | 'decline'>(record.status === 'Acknowledged' ? 'approve' : 'acknowledge')
  const [reason, setReason] = useState(''), [saving, setSaving] = useState(false), [error, setError] = useState('')
  return <Dialog title={`${record.id} · ${queues[record.queue].title}`} onClose={onClose} className="admin-dialog">
    <div className="admin-dialog-body">
      <div className="aop-tabs" role="group" aria-label="Request details">
        <button type="button" aria-pressed={tab === 'details'} onClick={() => setTab('details')}>Details</button>
        {['support', 'reviews'].includes(record.queue) && <button type="button" aria-pressed={tab === 'operations'} onClick={() => setTab('operations')}>Customer responses</button>}
        <button type="button" aria-pressed={tab === 'history'} onClick={() => setTab('history')}>History · {record.history.length}</button>
      </div>
      {tab === 'details' && <><StatusBadge status={record.status} />
        <DetailList items={[[record.queue === 'kyc' || record.queue === 'advances' ? 'Staff member' : 'Customer', record.personId ? <Link key="person" to={`/${record.queue === 'kyc' || record.queue === 'advances' ? 'staff' : 'customers'}/${record.personId}`} onClick={onClose}>{record.person}</Link> : record.person], ['Branch', admin.state.branches.find(row => row.id === record.branchId)?.name ?? 'Not available'], ['Subject', record.subject], ...(record.orderId ? [['Order', <Link key="order" to={`/orders/${record.orderId}`} onClick={onClose}>{record.orderId}</Link>] as [string, ReactNode]] : []), ...record.facts]} />
        <p className="desk-request-detail">{record.detail}</p>
        {record.queue === 'privacy' && <RequestOperations record={record} />}
        {record.queue === 'privacy' && ['Requested', 'Acknowledged'].includes(record.status) && <div className="aop-inset">
          <Field label="Privacy decision"><select value={privacyAction} onChange={event => setPrivacyAction(event.target.value as typeof privacyAction)}>{record.status === 'Requested' && <option value="acknowledge">Acknowledge</option>}<option value="approve">Approve for backend processing</option><option value="decline">Decline</option></select></Field>
          <Field label="Decision note"><textarea minLength={5} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></Field>
          {error && <p role="alert" className="admin-form-error">{error}</p>}
          <Button disabled={saving || reason.trim().length < 5} onClick={() => { setSaving(true); setError(''); void reviewPrivacyRequest(record, privacyAction, reason).then(async () => { await desk.refresh(); onClose() }).catch(problem => setError(problem instanceof Error ? problem.message : 'Unable to review privacy request.')).finally(() => setSaving(false)) }}>{saving ? 'Saving…' : 'Save privacy decision'}</Button>
        </div>}
      </>}
      {tab === 'history' && (record.history.length ? <ol className="ops-timeline">{record.history.map((event, index) => <li key={index}><span /><div><strong>{event.status} · {event.actor}</strong><p>{event.note}</p><small>{displayDate(event.at)}</small></div></li>)}</ol> : <p className="aop-empty">No activity recorded.</p>)}
      {tab === 'operations' && <RequestOperations record={record} />}
      <div className="admin-form-actions"><Button variant="secondary" onClick={onClose}>Close</Button></div>
    </div>
  </Dialog>
}
