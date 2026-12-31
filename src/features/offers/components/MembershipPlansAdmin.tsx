import { AdminSkeleton } from '@/components/admin/Primitives'
import { useEffect, useState, type FormEvent } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { registerAdminRefresh } from '@/features/admin/context/adminRefreshRegistry'
import { Dialog } from '@/components/admin/AdminDialog'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { Button } from '@/components/ui/Button'
import { Field, Panel, StatusBadge } from '@/components/admin/Primitives'
import { dayKey, money } from '@/utils/date'
import type { RecordRow } from '@/features/management/types'
import { deleteMembershipPlan, membershipPlanStatus, readMembershipPlans, saveMembershipPlan } from '../data/membershipPlansRepository'

function MembershipPlanForm({ initial, onClose, onSaved }: { initial: RecordRow | null; onClose: () => void; onSaved: () => void }) {
  const admin = useAdmin()
  const [value, setValue] = useState<RecordRow>(() => initial ? { ...initial } : {
    id: '', code: '', programName: 'Zippy Prime', name: '', benefit: '', description: '', actionLabel: 'View plan',
    price: 0, months: 1, branchId: 'all', starts: dayKey(), ends: '', sortOrder: 0, featured: false, status: 'Active',
  })
  const [error, setError] = useState(''), [saving, setSaving] = useState(false)
  const update = (key: string, next: string | number | boolean) => { setValue(previous => ({ ...previous, [key]: next })); setError('') }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!String(value['code']).trim() || !/^[A-Z0-9_-]{3,32}$/.test(String(value['code']).trim().toUpperCase())) { setError('Use 3–32 letters, numbers, underscores or hyphens for the code.'); return }
    if (String(value['programName']).trim().length < 2 || String(value['name']).trim().length < 2 || String(value['name']).trim().length > 100) { setError('Enter a program and package name up to 100 characters.'); return }
    if (String(value['benefit']).trim().length < 2 || String(value['description']).trim().length < 2 || String(value['actionLabel']).trim().length < 2) { setError('Enter the package benefit, description and action label.'); return }
    if (!(Number(value['price']) > 0) || !(Number(value['months']) >= 1 && Number(value['months']) <= 24) || (value['ends'] && String(value['ends']) < String(value['starts']))) { setError('Check the price, billing period and dates.'); return }
    setSaving(true)
    try { await saveMembershipPlan(value); onSaved(); onClose() }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to save this membership package.') }
    finally { setSaving(false) }
  }
  return <Dialog title={initial ? 'Edit membership package' : 'Add membership package'} onClose={() => { if (!saving) onClose() }} className="admin-dialog admin-dialog-wide"><form className="admin-dialog-body" onSubmit={event => void submit(event)}><div className="admin-form-grid">
    <Field label="Program name"><input required maxLength={100} value={String(value['programName'])} onChange={event => update('programName', event.target.value)} /></Field>
    <Field label="Package name"><input required maxLength={100} value={String(value['name'])} onChange={event => update('name', event.target.value)} /></Field>
    <Field label="Package code"><input required maxLength={32} value={String(value['code'])} onChange={event => update('code', event.target.value.toUpperCase())} /></Field>
    <Field label="Branch"><select value={String(value['branchId'])} onChange={event => update('branchId', event.target.value)}><option value="all">All branches</option>{admin.state.branches.filter(branch => branch.status === 'Active').map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></Field>
    <Field label="Benefit"><input required maxLength={240} value={String(value['benefit'])} onChange={event => update('benefit', event.target.value)} /></Field>
    <Field label="Price (INR)"><input required type="number" min="0.01" step="0.01" value={Number(value['price'])} onChange={event => update('price', Number(event.target.value))} /></Field>
    <Field label="Billing period (months)"><input required type="number" min="1" max="24" step="1" value={Number(value['months'])} onChange={event => update('months', Number(event.target.value))} /></Field>
    <Field label="Action label"><input required maxLength={40} value={String(value['actionLabel'])} onChange={event => update('actionLabel', event.target.value)} /></Field>
    <Field label="Starts"><input required type="date" value={String(value['starts'])} onChange={event => update('starts', event.target.value)} /></Field>
    <Field label="Ends (optional)"><input type="date" min={String(value['starts'])} value={String(value['ends'])} onChange={event => update('ends', event.target.value)} /></Field>
    <Field label="Display order"><input type="number" min="-100000" max="100000" step="1" value={Number(value['sortOrder'])} onChange={event => update('sortOrder', Number(event.target.value))} /></Field>
    <Field label="Status"><select value={String(value['status'])} onChange={event => update('status', event.target.value)}><option>Active</option><option>Inactive</option></select></Field>
    <Field label="Featured"><select value={value['featured'] ? 'yes' : 'no'} onChange={event => update('featured', event.target.value === 'yes')}><option value="no">No</option><option value="yes">Yes</option></select></Field>
    <div className="admin-full-field"><Field label="Description"><textarea required maxLength={1000} rows={3} value={String(value['description'])} onChange={event => update('description', event.target.value)} /></Field></div>
  </div>{error && <p className="admin-form-error" role="alert">{error}</p>}<div className="admin-form-actions"><Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save package'}</Button></div></form></Dialog>
}

export function MembershipPlansPanel() {
  const [rows, setRows] = useState<RecordRow[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState('')
  const [editing, setEditing] = useState<RecordRow | null | undefined>(undefined)
  async function refresh() { setLoading(true); try { setRows(await readMembershipPlans()); setError(''); return true } catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to load membership packages.'); return false } finally { setLoading(false) } }
  useEffect(() => { const unregister = registerAdminRefresh(refresh); void refresh(); return unregister }, [])
  async function remove(row: RecordRow) {
    if (!window.confirm(`Delete ${String(row['name'])}?`)) return
    try { await deleteMembershipPlan(row.id); await refresh() }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to delete membership package.') }
  }
  const columns: Column<RecordRow>[] = [
    { key: 'package', label: 'Package', render: row => <span className="admin-cell-stack"><strong>{String(row['name'])}</strong><small>{String(row['code'])}</small></span>, sortValue: row => String(row['name']) },
    { key: 'branch', label: 'Branch', render: row => String(row['branchName'] ?? 'All branches') },
    { key: 'price', label: 'Price', render: row => `${money(Number(row['price']))} / ${Number(row['months']) === 1 ? 'month' : `${row['months']} months`}`, sortValue: row => Number(row['price']), align: 'right' },
    { key: 'status', label: 'Status', render: row => <StatusBadge status={membershipPlanStatus(row)} /> },
    { key: 'actions', label: 'Actions', render: row => <div className="admin-row-actions"><button className="admin-text-button" onClick={() => setEditing(row)}>Edit</button><button className="admin-text-button" onClick={() => void remove(row)}>Delete</button></div> },
  ]
  return <Panel title="Membership packages" description="Live packages displayed in the Customer App Offers screen." action={<Button onClick={() => setEditing(null)}>Add package</Button>}>
    {loading ? <AdminSkeleton variant="table" /> : error ? <p role="alert">{error} <button onClick={() => void refresh()}>Retry</button></p> : <DataTable rows={rows} columns={columns} label="Membership packages" />}
    {editing !== undefined && <MembershipPlanForm initial={editing} onClose={() => setEditing(undefined)} onSaved={() => void refresh()} />}
  </Panel>
}
