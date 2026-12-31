import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Dialog } from '@/components/admin/AdminDialog'
import { AdminSkeleton, Field } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { manageBranchSlotRule, readBranchSlotRules, type BranchSlotKind, type BranchSlotRule } from '../data/branchSlotsRepository'
import './branch-time-slots.css'

const labels: Record<BranchSlotKind, string> = {
  pickup: 'Pickup', delivery: 'Delivery', counter_drop_off: 'Counter drop-off', counter_collection: 'Counter collection',
}
type Draft = { kind: BranchSlotKind; start: string; end: string; capacity: string; express: boolean; active: boolean }
const emptyDraft = (): Draft => ({ kind: 'pickup', start: '09:00', end: '12:00', capacity: '12', express: false, active: true })

export function BranchTimeSlotsDialog({ branch, onClose }: { branch: { id: string; name: string }; onClose: () => void }) {
  const [rows, setRows] = useState<BranchSlotRule[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<BranchSlotRule | null>(null)
  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const reload = useCallback(async () => {
    setLoading(true)
    try { setRows(await readBranchSlotRules(branch.id)); setError('') }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to load branch slots.') }
    finally { setLoading(false) }
  }, [branch.id])
  useEffect(() => { void reload() }, [reload])
  function edit(row: BranchSlotRule) {
    setEditing(row)
    setDraft({ kind: row.fulfillment_type, start: row.start, end: row.end,
      capacity: String(row.capacity), express: row.is_express, active: row.is_active })
    setError('')
  }
  function clear() { setEditing(null); setDraft(emptyDraft()); setError('') }
  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const capacity = Number(draft.capacity)
    if (draft.end <= draft.start || !Number.isInteger(capacity) || capacity < 1 || capacity > 500) {
      setError('Choose a later end time and capacity from 1 to 500.')
      return
    }
    setBusy(true); setError('')
    try {
      await manageBranchSlotRule({ action: editing ? 'update' : 'create', branch_id: branch.id,
        ...(editing ? { id: editing.id } : {}), fulfillment_type: draft.kind,
        start: draft.start, end: draft.end, capacity,
        is_express: draft.express, is_active: draft.active })
      clear(); await reload()
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to save slot.') }
    finally { setBusy(false) }
  }
  async function remove(row: BranchSlotRule) {
    if (busy || !window.confirm(`Delete the daily ${labels[row.fulfillment_type]} slot at ${row.start} IST? Existing bookings will stay assigned.`)) return
    setBusy(true); setError('')
    try { await manageBranchSlotRule({ action: 'delete', branch_id: branch.id, id: row.id }); if (editing?.id === row.id) clear(); await reload() }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to delete slot.') }
    finally { setBusy(false) }
  }
  return <Dialog title={`Manage Time Slots · ${branch.name}`} onClose={() => { if (!busy) onClose() }} className="branch-time-slots-dialog">
    <div className="admin-dialog-body">
      <p className="admin-callout">Daily IST slots repeat automatically for the next 30 days. Existing bookings and custom date schedules are preserved.</p>
      {loading ? <AdminSkeleton variant="table" rows={4} /> : <div className="branch-time-slots-list">
        {rows.length ? rows.map(row => <div className="branch-time-slot" key={row.id}>
          <div><strong>{labels[row.fulfillment_type]} · {row.start}–{row.end}</strong><small>{row.capacity} orders · {row.is_express ? 'Express' : 'Standard'} · {row.is_active ? 'Enabled' : 'Disabled'}</small></div>
          <div className="branch-time-slot-actions"><button type="button" className="admin-text-button" disabled={busy} onClick={() => edit(row)}>Edit</button><button type="button" className="admin-text-button" disabled={busy} onClick={() => void remove(row)}>Delete</button></div>
        </div>) : <p>No daily slots configured. Add one below.</p>}
      </div>}
      <form onSubmit={event => void save(event)} className="branch-time-slot-form">
        <strong>{editing ? 'Edit daily slot' : 'Add daily slot'}</strong>
        <div className="admin-form-grid">
          <Field label="Service"><select value={draft.kind} disabled={busy} onChange={event => setDraft(current => ({ ...current, kind: event.target.value as BranchSlotKind }))}>{Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>
          <Field label="Start · IST"><input type="time" required value={draft.start} disabled={busy} onChange={event => setDraft(current => ({ ...current, start: event.target.value }))} /></Field>
          <Field label="End · IST"><input type="time" required value={draft.end} disabled={busy} onChange={event => setDraft(current => ({ ...current, end: event.target.value }))} /></Field>
          <Field label="Capacity"><input type="number" min="1" max="500" step="1" required value={draft.capacity} disabled={busy} onChange={event => setDraft(current => ({ ...current, capacity: event.target.value }))} /></Field>
        </div>
        <label><input type="checkbox" checked={draft.express} disabled={busy} onChange={event => setDraft(current => ({ ...current, express: event.target.checked }))} /> Express slot</label>
        <label><input type="checkbox" checked={draft.active} disabled={busy} onChange={event => setDraft(current => ({ ...current, active: event.target.checked }))} /> Enabled for booking</label>
        {error && <p className="admin-form-error" role="alert">{error}</p>}
        <div className="admin-form-actions">{editing && <Button variant="secondary" type="button" disabled={busy} onClick={clear}>Cancel edit</Button>}<Button type="submit" disabled={busy || loading}>{busy ? 'Saving…' : editing ? 'Save changes' : 'Add slot'}</Button></div>
      </form>
    </div>
  </Dialog>
}
