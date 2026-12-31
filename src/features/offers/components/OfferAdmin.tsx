import { AdminSkeleton } from '@/components/admin/Primitives'
import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { registerAdminRefresh } from '@/features/admin/context/adminRefreshRegistry'
import { Dialog } from '@/components/admin/AdminDialog'
import { PageHeading, Panel, MetricCard, SearchBox, StatusBadge, Field, DetailList, EmptyState } from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { Button } from '@/components/ui/Button'
import { money, dayKey } from '@/utils/date'
import type { RecordRow } from '@/features/management/types'
import { deleteOffer, offerStatus, readOffers, saveOffer } from '../data/offersRepository'
import '../styles/offers.css'

function OfferForm({ initial, onClose, onSaved }: { initial: RecordRow | null; onClose: () => void; onSaved: () => void }) {
  const admin = useAdmin()
  const [value, setValue] = useState<RecordRow>(() => initial ? { ...initial } : {
    id: '', name: '', code: '', branchId: 'all', kind: 'Percentage', value: 10,
    minimum: 0, cap: 200, starts: dayKey(), ends: dayKey(), limit: 0, used: 0, status: 'Active',
  })
  const [error, setError] = useState(''), [saving, setSaving] = useState(false)
  const update = (key: string, next: string | number) => { setValue(previous => ({ ...previous, [key]: next })); setError('') }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!String(value['name']).trim() || String(value['name']).trim().length > 100) { setError('Enter an offer title up to 100 characters.'); return }
    if (!/^[A-Z0-9_-]{3,32}$/.test(String(value['code']).trim().toUpperCase())) { setError('Use 3–32 letters, numbers, underscores or hyphens for the code.'); return }
    if (String(value['ends']) < String(value['starts'])) { setError('End date must be on or after start date.'); return }
    if (!(Number(value['value']) > 0) || (value['kind'] === 'Percentage' && Number(value['value']) > 100) || Number(value['minimum']) < 0 || (value['kind'] === 'Percentage' && Number(value['cap']) < 0)) { setError('Check the discount value, minimum subtotal and maximum discount.'); return }
    if ((Number(value['limit']) > 0 && Number(value['limit']) < Number(value['used'])) || Number(value['limit']) < 0) { setError('Usage limit cannot be lower than recorded uses.'); return }
    setSaving(true)
    try { await saveOffer(value); onSaved(); onClose() }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to save this offer.') }
    finally { setSaving(false) }
  }
  const fields = <>
    <Field label="Offer title"><input required maxLength={100} value={String(value['name'])} onChange={event => update('name', event.target.value)} /></Field>
    <Field label="Code"><input required maxLength={32} value={String(value['code'])} onChange={event => update('code', event.target.value.toUpperCase())} /></Field>
    <Field label="Branch"><select value={String(value['branchId'])} onChange={event => update('branchId', event.target.value)}><option value="all">All branches</option>{admin.state.branches.filter(branch => branch.status === 'Active').map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></Field>
    <Field label="Discount type"><select value={String(value['kind'])} onChange={event => update('kind', event.target.value)}><option>Percentage</option><option>Fixed INR</option></select></Field>
    <Field label={value['kind'] === 'Percentage' ? 'Discount (%)' : 'Discount (INR)'}><input type="number" required min="0.01" max={value['kind'] === 'Percentage' ? 100 : 1000000} step="0.01" value={Number(value['value'])} onChange={event => update('value', Number(event.target.value))} /></Field>
    <Field label="Minimum subtotal (INR)"><input type="number" min="0" step="0.01" value={Number(value['minimum'])} onChange={event => update('minimum', Number(event.target.value))} /></Field>
    {value['kind'] === 'Percentage' && <Field label="Maximum discount (INR)"><input type="number" required min="0" step="0.01" value={Number(value['cap'])} onChange={event => update('cap', Number(event.target.value))} /></Field>}
    <Field label="Starts"><input type="date" required value={String(value['starts'])} onChange={event => update('starts', event.target.value)} /></Field>
    <Field label="Ends"><input type="date" required min={String(value['starts'])} value={String(value['ends'])} onChange={event => update('ends', event.target.value)} /></Field>
    <Field label="Usage limit (0 = unlimited)"><input type="number" min="0" step="1" value={Number(value['limit'])} onChange={event => update('limit', Number(event.target.value))} /></Field>
    <Field label="Status"><select value={String(value['status'])} onChange={event => update('status', event.target.value)}><option>Active</option><option>Inactive</option></select></Field>
  </>
  return <Dialog title={initial ? 'Edit offer' : 'Add offer'} onClose={() => { if (!saving) onClose() }} className="admin-dialog admin-dialog-wide"><form className="admin-dialog-body" onSubmit={event => void submit(event)}><div className="admin-form-grid">{fields}</div>{error && <p className="admin-form-error" role="alert">{error}</p>}<div className="admin-form-actions"><Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save offer'}</Button></div></form></Dialog>
}

export function OffersDirectory() {
  const admin = useAdmin()
  const [rows, setRows] = useState<RecordRow[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState('')
  const [query, setQuery] = useState(''), [editing, setEditing] = useState<RecordRow | null | undefined>(undefined)
  async function refresh() { setLoading(true); try { setRows(await readOffers()); setError(''); return true } catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to load offers.'); return false } finally { setLoading(false) } }
  useEffect(() => { const unregister = registerAdminRefresh(refresh); void refresh(); return unregister }, [])
  const visible = rows.filter(row => `${row['name']} ${row['code']} ${row['branchId']}`.toLowerCase().includes(query.trim().toLowerCase()))
  const branchLabel = (id: unknown) => id === 'all' ? 'All branches' : admin.state.branches.find(branch => branch.id === id)?.name ?? 'Branch unavailable'
  const columns: Column<RecordRow>[] = [
    { key: 'name', label: 'Offer', render: row => <Link className="admin-record-link" to={`/offers/${row.id}`}><strong>{String(row['name'])}</strong><small>{String(row['code'])}</small></Link> },
    { key: 'branch', label: 'Branch', render: row => branchLabel(row['branchId']) },
    { key: 'discount', label: 'Discount', render: row => `${row['kind'] === 'Percentage' ? `${row['value']}%` : money(Number(row['value']))}${row['kind'] === 'Percentage' ? ` · cap ${money(Number(row['cap']))}` : ''}` },
    { key: 'usage', label: 'Uses / limit', render: row => `${row['used']} / ${Number(row['limit']) || 'Unlimited'}` },
    { key: 'status', label: 'Status', render: row => <StatusBadge status={offerStatus(row)} /> },
    { key: 'actions', label: 'Actions', render: row => <div className="admin-row-actions"><Link className="admin-text-button" to={`/offers/${row.id}`}>Details</Link><button className="admin-text-button" onClick={() => setEditing(row)}>Edit</button></div> },
  ]
  return <><PageHeading eyebrow="PROMOTIONS" title="Offers" description="Manage discount offers and branch eligibility." actions={<Button onClick={() => setEditing(null)}>Add offer</Button>} />
    <div className="admin-metrics four-metrics"><MetricCard label="Offers" value={rows.length} note="Saved in Supabase" icon="receipt"/><MetricCard label="Active" value={rows.filter(row => offerStatus(row)==='Active').length} note="Currently available" icon="checkCircle" tone="green"/><MetricCard label="Recorded uses" value={rows.reduce((sum,row)=>sum+Number(row['used']),0)} note="Linked orders" icon="receipt" tone="pink"/></div>
    <Panel title="Offer directory" description={`${visible.length} matching offers`}><div className="admin-toolbar"><SearchBox label="Search offers" value={query} onChange={setQuery} placeholder="Search title or code…"/></div>{loading ? <AdminSkeleton variant="table" /> : error ? <p role="alert">{error} <button onClick={() => void refresh()}>Retry</button></p> : <DataTable rows={visible} columns={columns} label="Offers"/>}</Panel>
    {editing !== undefined && <OfferForm initial={editing} onClose={() => setEditing(undefined)} onSaved={() => void refresh()}/>}
  </>
}
export function OfferRecordPage() {
  const admin = useAdmin()
  const { id } = useParams(), navigate = useNavigate()
  const [row, setRow] = useState<RecordRow | null>(null), [loading, setLoading] = useState(true), [error,setError]=useState(''), [editing,setEditing]=useState(false), [statusSaving,setStatusSaving]=useState(false)
  async function refresh() { setLoading(true); try { setRow((await readOffers()).find(item => item.id===id) ?? null); setError(''); return true } catch(problem) { setError(problem instanceof Error ? problem.message : 'Unable to load offer.'); return false } finally { setLoading(false) } }
  useEffect(() => { const unregister = registerAdminRefresh(refresh); void refresh(); return unregister }, [id])
  if (loading) return <AdminSkeleton variant="table" />
  if (error) return <p role="alert">{error} <button onClick={() => void refresh()}>Retry</button></p>
  if (!row) return <EmptyState as="h1" title="Offer not found." action={<Link to="/offers">Back to offers</Link>}/>
  const currentRow = row
  const branchName = row['branchId'] === 'all' ? 'All branches' : admin.state.branches.find(branch => branch.id === row['branchId'])?.name ?? 'Branch unavailable'
  async function remove() {
    if (!window.confirm('Delete this offer? Offers used by orders cannot be deleted.')) return
    try { await deleteOffer(row!.id); navigate('/offers') }
    catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to delete offer.') }
  }
  async function toggleStatus() {
    setStatusSaving(true)
    setError('')
    try {
      await saveOffer({ ...currentRow, status: currentRow['status'] === 'Active' ? 'Inactive' : 'Active' })
      await refresh()
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Unable to change offer status.')
    } finally {
      setStatusSaving(false)
    }
  }
  return <><PageHeading eyebrow={`OFFER · ${row['code']}`} title={String(row['name'])} description={`${row['code']} · ${row['kind'] === 'Percentage' ? `${row['value']}% discount capped at ${money(Number(row['cap']))}` : money(Number(row['value']))} · ${branchName}`} actions={<><StatusBadge status={offerStatus(row)}/><Button onClick={() => setEditing(true)}>Edit offer</Button><Button variant="secondary" disabled={statusSaving} onClick={() => void toggleStatus()}>{statusSaving ? 'Saving…' : row['status'] === 'Active' ? 'Deactivate offer' : 'Activate offer'}</Button><Button variant="secondary" onClick={() => void remove()}>Delete offer</Button></>}/>{error && <p role="alert">{error}</p>}<Panel title="Offer details"><DetailList items={[['Code',row['code']],['Branch',branchName],['Minimum subtotal',money(Number(row['minimum']))],['Starts',row['starts']],['Ends',row['ends']],['Recorded uses',`${row['used']} / ${Number(row['limit'])||'Unlimited'}`],['Status',offerStatus(row)]]}/></Panel>{editing && <OfferForm initial={row} onClose={() => setEditing(false)} onSaved={() => { void refresh(); navigate(`/offers/${id}`) }}/>}</>
}
