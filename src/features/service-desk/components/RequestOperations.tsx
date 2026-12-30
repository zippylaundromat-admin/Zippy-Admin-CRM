import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/admin/Primitives'
import { StatusBadge } from '@/components/admin/Primitives'
import { displayDate } from '@/utils/date'
import { useServiceDesk } from '../context/ServiceDeskContext'
import { saveServiceDeskResponse } from '../data/serviceDeskRepository'
import type { DeskRecord } from '../types'
import '@/features/admin/operations/operations.css'

export function RequestOperations({ record }: { record: DeskRecord }) {
  const desk = useServiceDesk()
  const [body, setBody] = useState(''), [saving, setSaving] = useState(false), [error, setError] = useState('')
  if (!['support', 'reviews', 'privacy'].includes(record.queue)) return null
  if (record.queue === 'privacy') return <p className="aop-note">Privacy decisions require the secured review workflow. Account deletion is performed separately by the approved backend worker.</p>
  return <section className="aop-inset"><h3>Customer responses</h3>
    <details open={!record.messages?.length}><summary>Reply history · {record.messages?.length ?? 0}</summary>{record.messages?.map(message => <article className="aop-message" key={message.id}><div className="aop-inline"><strong>{message.channel}</strong><StatusBadge status={message.status} /></div><p>{message.body}</p><small>{message.actor} · {displayDate(message.at)}</small></article>)}</details>
    {(record.queue === 'support' || record.status !== 'Responded') && <><Field label="Customer-visible in-app response"><textarea rows={3} maxLength={1000} value={body} onChange={event => setBody(event.target.value)} /></Field>
      <Button variant="secondary" disabled={saving || body.trim().length < 5} onClick={() => { setSaving(true); setError(''); void saveServiceDeskResponse(record, body).then(async () => { setBody(''); await desk.refresh() }).catch(problem => setError(problem instanceof Error ? problem.message : 'Unable to save response.')).finally(() => setSaving(false)) }}>{saving ? 'Saving…' : 'Save response'}</Button>
      {error && <p role="alert" className="admin-form-error">{error}</p>}</>}
  </section>
}
