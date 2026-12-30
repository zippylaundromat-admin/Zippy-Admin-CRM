import { useState, type FormEvent } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/admin/Primitives'
import { useServiceDesk } from '../context/ServiceDeskContext'
import { createSupportIssue } from '../data/serviceDeskRepository'
export function CreateIssueDialog({ onClose }: { onClose: () => void }) {
  const admin = useAdmin(), desk = useServiceDesk()
  const [order, setOrder] = useState(''), [category, setCategory] = useState('Delay / tracking'), [detail, setDetail] = useState(''), [error, setError] = useState(''), [saving, setSaving] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    const selected = admin.state.orders.find(row => row.id === order && (admin.branchId === 'all' || row.branchId === admin.branchId))
    if (!selected) { setError('Choose an order in the selected branch.'); return }
    setSaving(true); setError('')
    try { await createSupportIssue(selected, category, detail); await desk.refresh(); onClose() }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to save the issue.') }
    finally { setSaving(false) }
  }
  return <Dialog title="Report an order issue" onClose={onClose} className="admin-dialog"><form className="admin-dialog-body" onSubmit={submit}>
    <Field label="Order"><select required value={order} onChange={event => setOrder(event.target.value)}><option value="">Choose an order</option>{admin.state.orders.filter(row => admin.branchId === 'all' || row.branchId === admin.branchId).map(row => <option key={row.id} value={row.id}>{row.id} · {row.snapshot.customer}</option>)}</select></Field>
    <Field label="Issue category"><select value={category} onChange={event => setCategory(event.target.value)}>{['Pickup / drop-off', 'Delay / tracking', 'Item care / missing item', 'Invoice / payment', 'Other'].map(value => <option key={value}>{value}</option>)}</select></Field>
    <Field label="Describe the issue"><textarea required minLength={10} maxLength={1000} value={detail} onChange={event => setDetail(event.target.value)} /></Field>
    {error && <p role="alert" className="admin-form-error">{error}</p>}<div className="admin-form-actions"><Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Create issue'}</Button></div>
  </form></Dialog>
}
