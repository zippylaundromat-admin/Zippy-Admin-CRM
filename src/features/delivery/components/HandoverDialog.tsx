import { useState, type FormEvent } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/admin/Primitives'
export function HandoverDialog({ taskId, onClose }: { taskId: string; onClose: () => void }) {
  const admin = useAdmin(), task = admin.state.deliveries.find(row => row.id === taskId)
  const [otp, setOtp] = useState(''), [bags, setBags] = useState('1'), [garments, setGarments] = useState('1'), [photo, setPhoto] = useState(''), [notes, setNotes] = useState(''), [confirmed, setConfirmed] = useState(false), [error, setError] = useState('')
  if (!task) return null
  function submit(event: FormEvent) {
    event.preventDefault()
    const result = admin.operate({ type: 'customerHandover', id: taskId, otp, bags: Number(bags), garments: Number(garments), photo, notes, confirmed })
    if (result.error) setError(result.error); else onClose()
  }
  return <Dialog title={`${task.kind} · customer handover`} onClose={onClose} className="admin-dialog"><form className="admin-dialog-body" onSubmit={submit}>
    <p className="admin-callout">Demo verification only. Use {task.kind === 'Pickup' ? '123456' : '654321'}. No SMS is sent. Pickup remains on route until its later branch receipt.</p>
    {task.kind === 'Pickup' && <>
      <Field label="Garments collected"><input type="number" required min="1" max="1000" step="1" value={garments} onChange={event => setGarments(event.target.value)} /></Field>
      <Field label="Bags collected"><input type="number" required min="1" max="100" step="1" value={bags} onChange={event => setBags(event.target.value)} /></Field>
      <Field label="Pickup photo · local demo reference"><input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" required onChange={event => { const file = event.target.files?.[0]; setPhoto(''); if (!file) return; if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size === 0 || file.size > 5 * 1024 * 1024) { event.target.value = ''; setError('Choose a non-empty JPG, PNG or WebP image up to 5 MB.'); return } setPhoto(file.name); setError('') }} /></Field>
      <p>Only the selected photo’s filename is retained for this demo. No image is uploaded or stored.</p>
    </>}
    <Field label="Customer OTP"><input required inputMode="numeric" autoComplete="off" pattern="[0-9]{6}" maxLength={6} value={otp} onChange={event => setOtp(event.target.value.replace(/\D/g, ''))} /></Field>
    <Field label="Handover notes"><textarea maxLength={300} value={notes} onChange={event => setNotes(event.target.value)} /></Field>
    <label className="ops-acknowledgement"><input type="checkbox" required checked={confirmed} onChange={event => setConfirmed(event.target.checked)} /><span>I confirm the garments and customer handover. This verified step cannot be undone.</span></label>
    {error && <p className="admin-form-error" role="alert">{error}</p>}
    <div className="admin-form-actions"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit">Verify demo handover</Button></div>
  </form></Dialog>
}
