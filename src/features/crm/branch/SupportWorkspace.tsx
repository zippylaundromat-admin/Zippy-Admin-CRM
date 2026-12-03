import { useEffect, useState, type FormEvent } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useManagement } from '@/features/management/context/ManagementContext'
import { text } from '@/features/management/types'
import { dayKey, displayDate, makeId } from '@/utils/date'
import { useCrmAccess } from '../access/CrmAccessContext'
import { useCrm } from '../context/CrmContext'
import { CrmBadge, CrmPanel, CrmTable } from '../components/CrmPrimitives'
import { Dialog } from '../components/CrmDialog'
import { branchSnapshot, updateBranch, useBranchWorkflows, type SupportIssue } from './store'
import './branch-workflows.css'
const categories = ['Pickup / drop-off', 'Delay / tracking', 'Item care / missing item', 'Invoice / payment', 'Other']
export function BranchSupportWorkspace() {
  const admin = useAdmin(), management = useManagement(), crm = useCrm(), access = useCrmAccess(), state = useBranchWorkflows(), [status, setStatus] = useState('all'), [selected, setSelected] = useState<string | null>(null)
  useEffect(() => {
    const existing = branchSnapshot().issues, seen = new Set(existing.map(issue => issue.branchId)), issues = [...existing]
    for (const order of admin.state.orders) {
      if (!access.canBranch(order.branchId) || seen.has(order.branchId)) continue
      seen.add(order.branchId); issues.push({ id: `BR-SUPPORT-${order.branchId}`, branchId: order.branchId, orderId: order.id, customer: order.snapshot.customer, category: 'Delay / tracking', detail: 'Please confirm the expected delivery time for this order.', ownerId: '', status: 'Open', replies: [], events: [{ at: `${dayKey()}T09:00:00+05:30`, actor: 'Customer · static sample', detail: 'Order issue received by branch.' }] })
    }
    if (issues.length !== existing.length) updateBranch({ issues })
  }, [admin.state.orders, access])
  const rows = state.issues.filter(issue => access.canBranch(issue.branchId) && (admin.branchId === 'all' || issue.branchId === admin.branchId) && (status === 'all' || issue.status === status) && `${issue.id} ${issue.orderId} ${issue.customer} ${issue.category}`.toLowerCase().includes(crm.search.toLowerCase()))
  return <><CrmPanel title="Branch order support" action={access.can('tasks', 'manage') && <button type="button" className="crm-button crm-button-light" onClick={() => setSelected('new')}>Log issue</button>}><div className="crm-queue-tools"><div className="crm-tabs" role="group" aria-label="Support status">{['all', 'Open', 'In progress', 'Resolved', 'Escalated'].map(value => <button type="button" key={value} aria-pressed={status === value} onClick={() => setStatus(value)}>{value === 'all' ? 'All issues' : value}</button>)}</div></div><CrmTable key={`${status}-${admin.branchId}-${crm.search}`} rows={rows} pageSize={5} label="Branch support issues" columns={[
    { key: 'issue', label: 'Issue / order', render: issue => <span className="crm-cell-stack"><strong>{issue.id}</strong><small>{issue.orderId} · {issue.customer}</small></span> }, { key: 'category', label: 'Category', render: issue => issue.category }, { key: 'owner', label: 'Owner', render: issue => { const owner = management.state.records.staff.find(row => row.id === issue.ownerId); return owner ? text(owner, 'name') : 'Unassigned' } }, { key: 'status', label: 'Status', render: issue => <CrmBadge status={issue.status} /> }, { key: 'action', label: 'Details', render: issue => <button type="button" className="crm-text-button" onClick={() => setSelected(issue.id)}>View issue</button> },
  ]} /></CrmPanel>{selected !== null && <BranchSupportDialog issueId={selected === 'new' ? '' : selected} onClose={() => setSelected(null)} />}</>
}
export function BranchSupportDialog({ initialOrderId = '', issueId = '', onClose }: { initialOrderId?: string; issueId?: string; onClose: () => void }) {
  const admin = useAdmin(), management = useManagement(), access = useCrmAccess(), state = useBranchWorkflows()
  const issue = state.issues.find(issue => (issueId ? issue.id === issueId : !!initialOrderId && issue.orderId === initialOrderId && !['Resolved', 'Escalated'].includes(issue.status)) && access.canBranch(issue.branchId))
  const orders = admin.state.orders.filter(order => access.canBranch(order.branchId) && (admin.branchId === 'all' || order.branchId === admin.branchId))
  const [orderId, setOrderId] = useState(issue?.orderId ?? initialOrderId), [category, setCategory] = useState(issue?.category ?? categories[0]!), [description, setDescription] = useState(issue?.detail ?? '')
  const [ownerId, setOwnerId] = useState(issue?.ownerId ?? ''), [status, setStatus] = useState<SupportIssue['status']>(issue?.status ?? 'Open'), [note, setNote] = useState(''), [reply, setReply] = useState(''), [tab, setTab] = useState('details'), [error, setError] = useState('')
  const order = orders.find(order => order.id === orderId), canManage = access.can('tasks', 'manage') && !!order && access.canBranch(order.branchId)
  const owners = management.state.records.staff.filter(row => text(row, 'branchId') === order?.branchId && text(row, 'status') === 'Active')
  function save(event: FormEvent) {
    event.preventDefault()
    if (!canManage || !order) return
    if (!issue && state.issues.some(row => row.orderId === order.id && row.category === category && !['Resolved', 'Escalated'].includes(row.status))) { setError('An open issue already exists for this order and category. Open it from Branch order support.'); return }
    if (description.trim().length < 10 || description.trim().length > 1000) { setError('Describe the issue in 10–1,000 characters.'); return }
    if (!owners.some(owner => owner.id === ownerId)) { setError('Choose an active owner in this branch.'); return }
    if (['Resolved', 'Escalated'].includes(status) && note.trim().length < 5) { setError('Add a resolution or escalation reason of at least five characters.'); return }
    if (issue && ['Resolved', 'Escalated'].includes(issue.status)) { setError('This issue is closed for branch actions.'); return }
    const eventRow = { at: new Date().toISOString(), actor: admin.state.profileName, detail: `${status} · ${note.trim() || 'Branch owner assigned.'}` }
    const next: SupportIssue = { id: issue?.id ?? makeId('BR-ISS'), branchId: order.branchId, orderId: order.id, customer: order.snapshot.customer, category, detail: description.trim(), ownerId, status, replies: issue?.replies ?? [], events: [...(issue?.events ?? []), eventRow] }
    updateBranch({ issues: issue ? state.issues.map(row => row.id === issue.id ? next : row) : [next, ...state.issues] }); admin.notify(status === 'Escalated' ? 'Escalation recorded for Global Admin review · static data.' : 'Branch support issue saved.'); onClose()
  }
  function sendReply() {
    if (!issue || !canManage || ['Resolved', 'Escalated'].includes(issue.status) || reply.trim().length < 5 || reply.trim().length > 1000) { setError('Enter a customer response of 5–1,000 characters on an open issue.'); return }
    const at = new Date().toISOString(), actor = admin.state.profileName
    updateBranch({ issues: state.issues.map(row => row.id === issue.id ? { ...row, replies: [...row.replies, { body: reply.trim(), at, actor }], events: [...row.events, { at, actor, detail: 'Customer-visible reply recorded · static delivery.' }] } : row) }); setReply(''); setError('')
  }
  return <Dialog title={issue ? `${issue.id} · Branch support` : 'Log order issue'} className="crm-branch-popup" onClose={onClose}><div className="crm-branch-tabs" role="group" aria-label="Issue sections">{['details', ...(issue ? ['replies', 'history'] : [])].map(value => <button type="button" key={value} aria-pressed={tab === value} onClick={() => { setTab(value); setError('') }}>{value === 'details' ? 'Issue details' : value === 'replies' ? 'Customer replies' : 'History'}</button>)}</div>
    {tab === 'details' && <form className="crm-form" onSubmit={save}><label>Customer order<select required disabled={!!issue || !access.can('tasks', 'manage')} value={orderId} onChange={event => { setOrderId(event.target.value); setOwnerId('') }}><option value="">Choose branch order</option>{orders.map(order => <option key={order.id} value={order.id}>{order.id} · {order.snapshot.customer}</option>)}</select></label><div className="crm-branch-grid"><label>Category<select disabled={!!issue || !canManage} value={category} onChange={event => setCategory(event.target.value)}>{categories.map(value => <option key={value}>{value}</option>)}</select></label><label>Branch owner<select required disabled={!canManage || !!issue && ['Resolved', 'Escalated'].includes(issue.status)} value={ownerId} onChange={event => setOwnerId(event.target.value)}><option value="">Assign owner</option>{owners.map(owner => <option key={owner.id} value={owner.id}>{text(owner, 'name')}</option>)}</select></label></div><label>Issue description<textarea required minLength={10} maxLength={1000} disabled={!!issue || !canManage} value={description} onChange={event => setDescription(event.target.value)} /></label><div className="crm-branch-grid"><label>Status<select disabled={!canManage || !!issue && ['Resolved', 'Escalated'].includes(issue.status)} value={status} onChange={event => setStatus(event.target.value as SupportIssue['status'])}>{['Open', 'In progress', 'Resolved', 'Escalated'].map(value => <option key={value}>{value}</option>)}</select></label><label>Resolution / escalation reason<textarea maxLength={500} disabled={!canManage} value={note} onChange={event => setNote(event.target.value)} /></label></div>{error && <p className="crm-error" role="alert">{error}</p>}<div className="crm-dialog-actions"><button type="button" className="crm-button crm-button-light" onClick={onClose}>Close</button>{canManage && (!issue || !['Resolved', 'Escalated'].includes(issue.status)) && <button type="submit" className="crm-button">Save issue</button>}</div></form>}
    {tab === 'replies' && issue && <div className="crm-form">{issue.replies.length ? issue.replies.map((row, i) => <div className="crm-branch-reply" key={i}>{row.body}<small>{row.actor} · {displayDate(row.at)} · Recorded locally</small></div>) : <p className="crm-branch-note">No customer replies recorded.</p>}{canManage && !['Resolved', 'Escalated'].includes(issue.status) && <><label>Customer-visible reply<textarea minLength={5} maxLength={1000} value={reply} onChange={event => setReply(event.target.value)} /></label><button type="button" className="crm-button" disabled={reply.trim().length < 5} onClick={sendReply}>Record reply</button></>}{error && <p className="crm-error" role="alert">{error}</p>}</div>}
    {tab === 'history' && issue && <div className="crm-form"><ul className="crm-branch-audit">{[...issue.events].reverse().map((event, i) => <li key={i}>{event.detail}<small>{event.actor} · {displayDate(event.at)}</small></li>)}</ul></div>}
  </Dialog>
}
