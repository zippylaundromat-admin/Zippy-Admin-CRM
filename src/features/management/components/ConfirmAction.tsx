import { useState, type FormEvent } from 'react'
import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/admin/Primitives'
import type { Result } from '../context/ManagementContext'
export function ConfirmAction({ title, note, reasonRequired = false, onConfirm, onClose }: { title: string; note: string; reasonRequired?: boolean; onConfirm: (reason: string) => Result; onClose: () => void }) {
  const [reason, setReason] = useState(''), [error, setError] = useState('')
  function submit(event: FormEvent) { event.preventDefault(); const result = onConfirm(reason); if (result.error) { setError(result.error); return } onClose() }
  return <Dialog title={title} onClose={onClose} className="admin-dialog"><form className="admin-dialog-body" onSubmit={submit}><p>{note}</p>{reasonRequired && <Field label="Reason"><textarea required minLength={3} maxLength={300} value={reason} onChange={(event) => setReason(event.target.value)} /></Field>}{error && <p className="admin-form-error" role="alert">{error}</p>}<div className="admin-form-actions"><Button variant="secondary" onClick={onClose}>Go back</Button><Button type="submit">Confirm demo action</Button></div></form></Dialog>
}
