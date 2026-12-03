import { useEffect, useId, useRef, useState } from 'react'
import { Icon } from '@/components/ui/Icon'
import { displayDate, money } from '@/utils/date'
import { exportCsv } from '@/utils/exportCsv'
import { useFinanceContext } from '@/features/branch-finance/useFinanceContext'
import { newFinanceEntry, useFinanceEntries } from '@/features/branch-finance/store'
import { AdminFinanceEntryForm } from './AdminFinanceEntryForm'
import { AdminFinanceDetails } from './AdminFinanceDetails'
import { adminFinanceStatus, canReviewBranchRequest, isBranchFinanceRequest } from './presentation'
import { statusLabel, paymentLabel, type FinanceEntry, type FinanceKind, type FinanceStatus } from '@/features/branch-finance/types'
import { AdminFinanceDecision, AdminFinanceHistory } from './AdminFinanceDecision'
import '@/features/branch-finance/finance.css'
import './admin-finance.css'

export function AdminFinanceWorkspace({ kind, initialId = '', onCloseInitial }: { kind: FinanceKind; initialId?: string; onCloseInitial?: (() => void) | undefined }) {
  const finance = useFinanceContext('Admin', true), { context } = finance, entries = useFinanceEntries(), income = kind === 'income'
  const initialSource = useRef('')
  const tabsId = useId(), [tab, setTab] = useState<'branch' | 'manual'>('branch')
  const [status, setStatus] = useState<FinanceStatus | 'all' | 'recorded'>('Submitted'), [branchFilter, setBranch] = useState('scope'), [query, setQuery] = useState(''), [staffFilter, setStaff] = useState('all'), [method, setMethod] = useState('all')
  const [from, setFrom] = useState(''), [to, setTo] = useState(''), [position, setPosition] = useState({ key: '', page: 1 })
  const [viewId, setView] = useState(initialId), [historyId, setHistory] = useState(''), [editing, setEditing] = useState<FinanceEntry | null>(null), [decision, setDecision] = useState<{ id: string; status: 'Approved' | 'Rejected' } | null>(null)
  const branches = context.branches.filter(branch => finance.branchId === 'all' || branch.id === finance.branchId)
  const selectedBranch = branchFilter !== 'scope' && branches.some(branch => branch.id === branchFilter) ? branchFilter : finance.branchId
  const branchScoped = entries.filter(entry => entry.kind === kind && context.branches.some(branch => branch.id === entry.branchId) && (selectedBranch === 'all' || entry.branchId === selectedBranch))
  const branchRequests = branchScoped.filter(entry => isBranchFinanceRequest(entry) && entry.status !== 'Draft')
  const manualEntries = branchScoped.filter(entry => !isBranchFinanceRequest(entry))
  const scoped = tab === 'branch' ? branchRequests : manualEntries
  const matchesStatus = (entry: FinanceEntry, value: typeof status) => value === 'all' || (value === 'recorded' ? ['Submitted', 'Approved'].includes(entry.status) : entry.status === value)
  const filterLabel = (value: typeof status) => value === 'all' ? 'All statuses' : value === 'recorded' ? 'Recorded' : value === 'Rejected' && tab === 'manual' ? 'Needs correction' : statusLabel(value)
  const statuses: (typeof status)[] = tab === 'branch' ? ['Submitted', 'Approved', 'Rejected', 'all'] : ['all', 'recorded', 'Draft', 'Rejected']
  const activeFilters = [staffFilter !== 'all', method !== 'all', !!from, !!to].filter(Boolean).length
  function changeTab(next: 'branch' | 'manual') { setTab(next); setStatus(next === 'branch' ? 'Submitted' : 'all') }
  useEffect(() => {
    const entry = entries.find(entry => entry.id === initialId)
    if (entry && initialId && initialSource.current !== initialId) { initialSource.current = initialId; setTab(isBranchFinanceRequest(entry) ? 'branch' : 'manual'); setStatus('all') }
  }, [initialId, entries])
  const rows = scoped.filter(entry => matchesStatus(entry, status) && (staffFilter === 'all' || entry.staffId === staffFilter) && (method === 'all' || entry.paymentMode === method) && (!from || entry.date >= from) && (!to || entry.date <= to) && `${entry.id} ${entry.title} ${entry.counterparty} ${entry.staffName} ${entry.reference} ${entry.documentNumber} ${context.branches.find(branch => branch.id === entry.branchId)?.name ?? ''}`.toLowerCase().includes(query.trim().toLowerCase())).sort((a, b) => (b.submittedAt || b.createdAt).localeCompare(a.submittedAt || a.createdAt))
  const pageKey = `${kind}-${tab}-${status}-${selectedBranch}-${staffFilter}-${method}-${from}-${to}-${query}`, pages = Math.max(1, Math.ceil(rows.length / 5)), page = Math.min(position.key === pageKey ? position.page : 1, pages)
  const available = (id: string) => entries.find(entry => entry.id === id && entry.kind === kind && context.branches.some(branch => branch.id === entry.branchId) && (!isBranchFinanceRequest(entry) || entry.status !== 'Draft'))
  const viewing = available(viewId), history = available(historyId), reviewing = decision ? available(decision.id) : undefined
  const pending = branchRequests.filter(entry => entry.status === 'Submitted'), approved = scoped.filter(entry => entry.status === 'Approved' || tab === 'manual' && entry.status === 'Submitted')
  function addEntry() {
    const entry = newFinanceEntry(kind, context), branch = context.branches.find(branch => branch.id === selectedBranch && branch.active)
    if (branch) { entry.branchId = branch.id; const person = context.staff.find(person => person.branchId === branch.id && person.active); entry.staffId = person?.id ?? ''; entry.staffName = person?.name ?? '' }
    changeTab('manual'); setEditing(entry)
  }
  function closeView() { setView(''); if (initialId && onCloseInitial) onCloseInitial() }
  function exportRows() { exportCsv(`zippy-admin-${kind}.csv`, [tab === 'branch' ? 'Request' : 'Entry', 'Branch', 'Staff', 'Title', 'Date', 'Category', 'Amount INR', 'Status', 'Payment status', 'Paid/received INR', 'Reference', 'Attachments'], rows.map(entry => [entry.id, context.branches.find(branch => branch.id === entry.branchId)?.name ?? entry.branchId, entry.staffName, entry.title, entry.date, entry.category, entry.amount, adminFinanceStatus(entry), paymentLabel(entry.kind, entry.paymentState), entry.amountPaid, entry.reference, entry.attachments.length])) }
  return <div className="bf-workspace bf-admin af-workspace"><header className="bf-heading"><div><span className="bf-eyebrow">ADMIN · BRANCH FINANCE</span><h2>{income ? 'Income' : 'Expenses'}</h2><p>{income ? 'Non-order income and branch receipt requests.' : 'Branch expenses, bills and payment requests.'}</p></div><div className="bf-actions"><button type="button" className="bf-button bf-secondary" onClick={exportRows}><Icon name="download" size={16} />Export</button><button type="button" className="bf-button" onClick={addEntry}><Icon name="plus" size={17} />Add {income ? 'Income' : 'Expense'}</button></div></header>
    <div className="af-source-tabs" role="tablist" aria-label="Entry source" onKeyDown={event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
      event.preventDefault()
      const next = event.key === 'Home' ? 'branch' : event.key === 'End' ? 'manual' : tab === 'branch' ? 'manual' : 'branch'
      changeTab(next); document.getElementById(`${tabsId}-${next}`)?.focus()
    }}>
      <button type="button" id={`${tabsId}-branch`} role="tab" tabIndex={tab === 'branch' ? 0 : -1} aria-selected={tab === 'branch'} aria-controls={`${tabsId}-panel`} onClick={() => changeTab('branch')}>Branch Requests<span>{branchRequests.length}</span></button>
      <button type="button" id={`${tabsId}-manual`} role="tab" tabIndex={tab === 'manual' ? 0 : -1} aria-selected={tab === 'manual'} aria-controls={`${tabsId}-panel`} onClick={() => changeTab('manual')}>Manual Entries<span>{manualEntries.length}</span></button>
    </div>
    <div id={`${tabsId}-panel`} role="tabpanel" aria-labelledby={`${tabsId}-${tab}`}>
    <div className="bf-metrics"><div><span>{tab === 'branch' ? 'Awaiting review' : 'Manual entries'}</span><strong>{tab === 'branch' ? pending.length : manualEntries.length}</strong><small>{money((tab === 'branch' ? pending : manualEntries).reduce((sum, entry) => sum + entry.amount, 0))}</small></div><div><span>{tab === 'branch' ? 'Approved amount' : 'Recorded amount'}</span><strong>{money(approved.reduce((sum, entry) => sum + entry.amount, 0))}</strong><small>{approved.length} {tab === 'branch' ? 'approved requests' : 'recorded entries'}</small></div><div><span>{tab === 'branch' ? 'Corrections requested' : 'Drafts & corrections'}</span><strong>{scoped.filter(entry => tab === 'branch' ? entry.status === 'Rejected' : ['Draft', 'Rejected'].includes(entry.status)).length}</strong><small>Reasons retained in history</small></div></div>
    {income && <p className="af-income-note"><Icon name="info" size={16} />Record non-order income here. Existing order payments stay in Payments and cannot be entered twice.</p>}
    <section className="bf-register"><div className="bf-status-tabs" role="group" aria-label={`${kind} status filters`}>{statuses.map(value => <button type="button" key={value} aria-pressed={status === value} onClick={() => setStatus(value)}>{filterLabel(value)}<span className="af-tab-count">{scoped.filter(entry => matchesStatus(entry, value)).length}</span></button>)}</div>
      <div className="bf-toolbar"><label className="bf-search"><Icon name="search" size={17} /><input type="search" aria-label={`Search ${kind} requests`} placeholder={tab === 'branch' ? 'Request, branch, staff or reference…' : 'Entry, branch, staff or reference…'} value={query} onChange={event => setQuery(event.target.value)} /></label><label className="af-branch-filter"><span className="sr-only">Filter branch</span><select value={branchFilter !== 'scope' && branches.some(branch => branch.id === branchFilter) ? branchFilter : 'scope'} onChange={event => { setBranch(event.target.value); setStaff('all') }}><option value="scope">{finance.branchId === 'all' ? 'All branches' : branches[0]?.name ?? 'Selected branch'}</option>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label><details className="bf-filters"><summary>Filters{activeFilters > 0 && <span className="af-tab-count">{activeFilters}</span>}</summary><div className="bf-filter-grid"><label className="bf-field">Submitting staff<select value={staffFilter} onChange={event => setStaff(event.target.value)}><option value="all">All staff</option>{context.staff.filter(person => selectedBranch === 'all' || person.branchId === selectedBranch).map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label><label className="bf-field">Payment method<select value={method} onChange={event => setMethod(event.target.value)}><option value="all">All methods</option>{['Cash', 'UPI', 'Card', 'Bank transfer', 'Cheque'].map(value => <option key={value}>{value}</option>)}</select></label><label className="bf-field">From<input type="date" max={to || undefined} value={from} onChange={event => setFrom(event.target.value)} /></label><label className="bf-field">Through<input type="date" min={from || undefined} value={to} onChange={event => setTo(event.target.value)} /></label><button type="button" className="bf-text-button" onClick={() => { setStaff('all'); setMethod('all'); setFrom(''); setTo('') }}>Clear filters</button></div></details></div>
      {finance.importError && <p className="bf-error" role="alert">{finance.importError}</p>}
      <div className="af-table-wrap"><table className={`af-table ${tab === 'manual' ? 'af-table-manual' : ''}`}><caption className="sr-only">Admin {income ? 'income' : 'expense'} {tab === 'branch' ? 'branch requests with separate approval and rejection actions' : 'manual entries'}</caption><thead><tr><th scope="col">{tab === 'branch' ? 'Request' : 'Entry'}</th><th scope="col">Branch / staff</th><th scope="col">Date</th><th scope="col">Amount</th><th scope="col">Status</th><th scope="col">Details</th>{tab === 'branch' && <><th scope="col">Approve</th><th scope="col">Reject</th></>}</tr></thead><tbody>{rows.slice((page - 1) * 5, page * 5).map(entry => <tr key={entry.id}>
        <td data-label={tab === 'branch' ? 'Request' : 'Entry'}><button type="button" className="af-request" onClick={() => setView(entry.id)}><strong>{entry.title || 'Untitled draft'}</strong><small>{entry.id}</small></button><span className="af-request-meta">{entry.attachments.length} attachment(s) · {isBranchFinanceRequest(entry) ? 'Branch request' : 'Manual entry'}</span></td>
        <td data-label="Branch / staff"><div className="af-cell-stack"><strong>{context.branches.find(branch => branch.id === entry.branchId)?.name ?? entry.branchId}</strong><small>{entry.staffName || 'Not recorded'}</small></div></td><td data-label="Date">{displayDate(entry.date)}</td>
        <td data-label="Amount"><div className="af-cell-stack"><strong>{money(entry.amount)}</strong><small>{paymentLabel(entry.kind, entry.paymentState)}</small></div></td><td data-label="Status"><span className={`bf-status bf-status-${tab === 'manual' && ['Submitted', 'Approved'].includes(entry.status) ? 'approved' : entry.status.toLowerCase()}`}>{adminFinanceStatus(entry)}</span></td>
        <td data-label="Details"><div className="af-detail-actions"><button type="button" className="bf-icon-button" title="View complete request" aria-label={`View ${entry.title || entry.id}`} onClick={() => setView(entry.id)}><Icon name="eye" size={16} /></button><button type="button" className="bf-icon-button" title={tab === 'branch' ? 'Approval history' : 'Entry history'} aria-label={`${tab === 'branch' ? 'Approval' : 'Entry'} history for ${entry.id}`} onClick={() => setHistory(entry.id)}><Icon name="clock" size={16} /></button></div></td>
        {tab === 'branch' && <><td data-label="Approve">{canReviewBranchRequest(entry) ? <button type="button" className="af-approve" aria-label={`Approve ${entry.id}`} onClick={() => setDecision({ id: entry.id, status: 'Approved' })}><Icon name="checkCircle" size={14} />Approve</button> : <span className="af-no-action">—</span>}</td><td data-label="Reject">{canReviewBranchRequest(entry) ? <button type="button" className="af-reject" aria-label={`Reject ${entry.id}`} onClick={() => setDecision({ id: entry.id, status: 'Rejected' })}><Icon name="close" size={14} />Reject</button> : <span className="af-no-action">—</span>}</td></>}

      </tr>)}</tbody></table></div>
      {!rows.length && <div className="bf-empty"><Icon name="receipt" size={26} /><strong>No matching {income ? 'income' : 'expense'} {tab === 'branch' ? 'requests' : 'entries'}</strong><p>Choose another branch, status or date range.</p></div>}
      <footer className="bf-pagination"><span aria-live="polite">{rows.length ? `${(page - 1) * 5 + 1}–${Math.min(page * 5, rows.length)} of ${rows.length}` : tab === 'branch' ? '0 requests' : '0 entries'}</span><div><button type="button" disabled={page === 1} onClick={() => setPosition({ key: pageKey, page: page - 1 })}>Previous</button><span>{page} / {pages}</span><button type="button" disabled={page === pages} onClick={() => setPosition({ key: pageKey, page: page + 1 })}>Next</button></div></footer>
    </section>
    </div>
    <div className="af-popup-scope">
    {initialId && viewId && !viewing && <p className="bf-note">This finance record is unavailable in the current workspace.</p>}
    {viewing && !editing && <AdminFinanceDetails entry={viewing} context={context} onClose={closeView} onMessage={finance.notify} onEdit={() => { setEditing(viewing); setView('') }} />}
    {editing && <AdminFinanceEntryForm branchRequest={isBranchFinanceRequest(editing)} key={editing.id} initial={editing} context={context} onClose={() => setEditing(null)} onSaved={message => { setTab(isBranchFinanceRequest(editing) ? 'branch' : 'manual'); setStatus('all'); setView(editing.id); finance.notify(message) }} />}
    {reviewing && canReviewBranchRequest(reviewing) && decision && <AdminFinanceDecision entry={reviewing} context={context} decision={decision.status} onClose={() => setDecision(null)} onSuccess={finance.notify} />}
    {history && <AdminFinanceHistory entry={history} onClose={() => setHistory('')} />}
    </div>
  </div>
}
