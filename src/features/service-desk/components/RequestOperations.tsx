import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Field, StatusBadge } from '@/components/admin/Primitives'
import { displayDate, money } from '@/utils/date'
import { useServiceDesk } from '../context/ServiceDeskContext'
import type { DeskRecord } from '../types'
import '@/features/admin/operations/operations.css'

export function RequestOperations({ record }: { record: DeskRecord }) {
  const desk = useServiceDesk(), [body, setBody] = useState(''), [channel, setChannel] = useState('In-app'), [error, setError] = useState('')
  if (!['support', 'reviews', 'advances', 'privacy'].includes(record.queue)) return null
  if (record.queue === 'advances') return <AdvanceOperations key={record.id} record={record} />
  if (record.queue === 'privacy') return <p className="aop-note">Administrative processing only. Completion records the static workflow; it does not delete customer accounts or data.</p>
  return <section className="aop-inset"><h3>Customer responses</h3>
    <details open={!record.messages?.length}><summary>Reply history · {record.messages?.length ?? 0}</summary>{record.messages?.map(message => <article className="aop-message" key={message.id}><div className="aop-inline"><strong>{message.channel}</strong><StatusBadge status={message.status} /></div><p>{message.body}</p><small>{message.actor} · {displayDate(message.at)}</small>{message.status !== 'Delivered' && <div className="aop-inline"><button type="button" className="admin-text-button" onClick={() => setError(desk.deliverReply(record.id, message.id, 'Delivered') ?? '')}>{message.status === 'Failed' ? 'Retry sample delivery' : 'Simulate delivery'}</button>{message.status === 'Queued' && <button type="button" className="admin-text-button" onClick={() => setError(desk.deliverReply(record.id, message.id, 'Failed') ?? '')}>Simulate failure</button>}</div>}</article>)}</details>
    <div className="aop-grid"><label className="aop-field"><span>Channel</span><select value={channel} onChange={event => setChannel(event.target.value)}>{['In-app', 'Email', 'SMS', 'WhatsApp'].map(value => <option key={value}>{value}</option>)}</select></label></div>
    <Field label="Customer-visible response"><textarea rows={3} maxLength={1000} value={body} onChange={event => setBody(event.target.value)} /></Field>
    <div className="aop-inline"><Button variant="secondary" disabled={body.trim().length < 5 || record.messages?.some(message => message.status === 'Queued')} onClick={() => { const problem = desk.reply(record.id, body, channel); setError(problem ?? ''); if (!problem) setBody('') }}>Queue response</Button><small className="aop-note">Static delivery preview</small></div>
    {error && <p className="admin-form-error" role="alert">{error}</p>}
  </section>
}
function AdvanceOperations({ record }: { record: DeskRecord }) {
  const desk = useServiceDesk(), [reference, setReference] = useState(''), [months, setMonths] = useState(2), [amount, setAmount] = useState(''), [error, setError] = useState('')
  const advance = record.advance, paid = advance?.payments.reduce((sum, row) => sum + row.amount, 0) ?? 0, remaining = Math.round((record.amount - paid) * 100) / 100
  const canDisburse = record.status === 'Approved' && !advance
  function save() { const problem = desk.advanceAction(record.id, advance ? 'repay' : 'disburse', Number(amount), reference, months); setError(problem ?? ''); if (!problem) { setReference(''); setAmount('') } }
  return <section className="aop-inset"><h3>Disbursement & repayment</h3>
    <div className="aop-summary"><span>Advance {money(record.amount)}</span><strong>{money(remaining)} remaining</strong></div>
    {advance && <><p className="aop-note">Disbursed {displayDate(advance.at)} · {advance.reference}</p><details><summary>Instalment schedule · {advance.months} months</summary><div className="aop-table-scroll"><table className="aop-table"><thead><tr><th>Instalment</th><th>Due</th><th>Amount</th><th>Status</th></tr></thead><tbody>{Array.from({ length: advance.months }, (_, index) => {
      const date = new Date(advance.at), day = date.getDate(); date.setDate(1); date.setMonth(date.getMonth() + index + 1); const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate(); date.setDate(Math.min(day, lastDay))
      const cents = Math.round(record.amount * 100), unit = Math.floor(cents / advance.months), due = (index === advance.months - 1 ? cents - unit * index : unit) / 100, cumulative = (index === advance.months - 1 ? cents : unit * (index + 1)) / 100
      return <tr key={index}><td>{index + 1}</td><td>{displayDate(date.toISOString())}</td><td>{money(due)}</td><td>{paid >= cumulative ? 'Paid' : paid > cumulative - due ? 'Partial' : 'Pending'}</td></tr>
    })}</tbody></table></div></details>
      {advance.payments.length > 0 && <details><summary>Repayment history · {advance.payments.length}</summary>{advance.payments.map(payment => <p key={payment.reference} className="aop-note">{displayDate(payment.at)} · {payment.reference} · {money(payment.amount)}</p>)}</details>}
    </>}
    {(canDisburse || (advance && remaining > 0)) && <><div className="aop-grid">
      <label className="aop-field"><span>{advance ? 'Repayment' : 'Disbursement'} reference</span><input maxLength={100} value={reference} onChange={event => setReference(event.target.value)} /></label>
      {advance ? <label className="aop-field"><span>Repayment amount · INR</span><input type="number" min="0.01" max={remaining} step="0.01" value={amount} onChange={event => setAmount(event.target.value)} /></label> : <label className="aop-field"><span>Repayment months</span><input type="number" min={1} max={12} step={1} value={months} onChange={event => setMonths(Number(event.target.value))} /></label>}
    </div><div className="aop-footer"><Button variant="secondary" disabled={reference.trim().length < 3} onClick={save}>{advance ? 'Record repayment' : 'Record disbursement'}</Button></div></>}
    {!advance && !canDisburse && <p className="aop-note">Approval is required before recording a disbursement.</p>}
    {advance && remaining === 0 && <StatusBadge status="Repaid" />}
    <p className="aop-note">Static financial records. No bank transfer or automatic payroll deduction.</p>
    {error && <p className="admin-form-error" role="alert">{error}</p>}
  </section>
}
