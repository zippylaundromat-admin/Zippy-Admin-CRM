import { useRef, useState, type FormEvent } from 'react'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { changeStaffRecord, type StaffRecord, type StaffRecordAction } from '../data/staffRepository'

const labels = { activate: 'Activate', deactivate: 'Deactivate', delete: 'Delete' }

export function StaffRecordActionDialog({ record, action, onClose, onSaved }: {
  record: StaffRecord
  action: StaffRecordAction
  onClose: () => void
  onSaved: () => void
}) {
  const pending = useRef(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (pending.current) return
    pending.current = true
    setSaving(true)
    setError('')
    try {
      await changeStaffRecord(record, action)
      onSaved()
      onClose()
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Unable to update the staff record.')
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  const explanation = action === 'delete'
    ? 'This permanently removes the roster record or invitation draft.'
    : record.registry
      ? 'This changes the roster status. Sign-in access is managed separately.'
      : 'This changes access for the selected branch assignment.'

  return <Dialog title={`${labels[action]} ${record.name}?`} onClose={() => { if (!pending.current) onClose() }}>
    <form className="admin-dialog-body" onSubmit={event => void submit(event)}>
      <p>{explanation}</p>
      {error && <p className="admin-form-error" role="alert">{error}</p>}
      <div className="admin-form-actions">
        <Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
        <Button className="staff-confirm-action" data-action={action} type="submit" disabled={saving}>
          {saving ? 'Saving…' : labels[action]}
        </Button>
      </div>
    </form>
  </Dialog>
}
