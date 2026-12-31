import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Dialog } from '@/components/ui/Dialog'
import { Icon } from '@/components/ui/Icon'
import { useAdmin } from '@/features/admin/context/AdminContext'
import type { AccessStore } from '@/features/crm/access/CrmAccessContext'
import { getSupabaseClient } from '@/lib/supabase/client'
import { registerAdminRefresh } from '@/features/admin/context/adminRefreshRegistry'
import { dayKey, displayDate, money } from '@/utils/date'
import { exportCsv } from '@/utils/exportCsv'
import { loadFinanceEntries, loadFinanceHistory, loadOrderReceipts, markExpensePaid, reviewFinanceEntry, saveFinanceEntry, type FinanceKind, type LiveFinanceEntry, type OrderReceipt } from './liveFinance'
import './finance.css'
import './live-finance.css'

const expenseCategories = ['Supplies', 'Utilities', 'Maintenance', 'Transport', 'Rent', 'Staff reimbursement', 'Other']
const incomeCategories = ['Scrap sale', 'Interest', 'Rental income', 'Supplier reimbursement', 'Other non-order income']
const amount = (paise: number) => money(paise / 100)
const errorText = (error: unknown) => error instanceof Error ? error.message : 'The finance operation could not be completed.'
const statusName = (value: string) => value === 'pending' ? 'Submitted' : value[0]?.toUpperCase() + value.slice(1)

type Draft = { branch_id: string; title: string; category: string; amount: string; expense_date: string; payee_name: string; document_number: string; reference: string; description: string; reported_paid: string; payment_method: string; payment_date: string }
const emptyDraft = (branch: string, kind: FinanceKind): Draft => ({ branch_id: branch, title: '', category: (kind === 'income' ? incomeCategories : expenseCategories)[0]!, amount: '', expense_date: dayKey(), payee_name: '', document_number: '', reference: '', description: '', reported_paid: '0', payment_method: '', payment_date: dayKey() })
const draftFrom = (entry: LiveFinanceEntry): Draft => ({ branch_id: entry.branch_id, title: entry.title, category: entry.category, amount: String(entry.amount_paise / 100), expense_date: entry.expense_date, payee_name: entry.payee_name, document_number: entry.document_number ?? '', reference: String(entry.finance_data['reference'] ?? ''), description: entry.description ?? '', reported_paid: String(Number(entry.finance_data['reported_paid_paise'] ?? 0) / 100), payment_method: String(entry.finance_data['payment_method'] ?? ''), payment_date: String(entry.finance_data['payment_date'] ?? dayKey()) })

export function LiveFinanceWorkspace({ workspace, kind, crmAccess, initialId, onCloseInitial, crmLoadingFallback, crmLoadingValue }: { workspace: 'crm' | 'admin'; kind: FinanceKind; crmAccess?: AccessStore; initialId?: string; onCloseInitial?: () => void; crmLoadingFallback?: ReactNode; crmLoadingValue?: ReactNode }) {
  const admin = useAdmin()
  const [entries, setEntries] = useState<LiveFinanceEntry[]>([]), [receipts, setReceipts] = useState<OrderReceipt[]>([])
  const [error, setError] = useState(''), [dataError, setDataError] = useState(''), [notice, setNotice] = useState(''), [loading, setLoading] = useState(true)
  const [tab, setTab] = useState<'requests' | 'manual' | 'orders'>('requests'), [status, setStatus] = useState('all')
  const [query, setQuery] = useState(''), [from, setFrom] = useState(''), [to, setTo] = useState(''), [branch, setBranch] = useState('scope'), [page, setPage] = useState(1)
  const [editing, setEditing] = useState<LiveFinanceEntry | 'new' | null>(null), [draft, setDraft] = useState<Draft>(() => emptyDraft('', kind))
  const [view, setView] = useState<LiveFinanceEntry | null>(null), [history, setHistory] = useState<Awaited<ReturnType<typeof loadFinanceHistory>>>([])
  const [decision, setDecision] = useState<'approve' | 'reject' | null>(null), [reason, setReason] = useState(''), [busy, setBusy] = useState(false)
  const [paying, setPaying] = useState(false), [payMethod, setPayMethod] = useState('cash'), [payReference, setPayReference] = useState('')
  const openedInitial = useRef('')
  const branches = admin.state.branches.filter(item => workspace === 'admin'
    ? admin.branchId === 'all' || item.id === admin.branchId
    : crmAccess?.canBranch(item.id))
  const branchId = branch !== 'scope' && branches.some(item => item.id === branch) ? branch : admin.branchId
  const canManage = (id: string) => workspace === 'admin'
    ? branches.some(item => item.id === id)
    : !!crmAccess?.can('expenses', 'manage', id)
  const canApprove = (id: string) => workspace === 'admin' && branches.some(item => item.id === id)

  const refresh = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    try {
      const [nextEntries, nextReceipts] = await Promise.all([loadFinanceEntries(), kind === 'income' ? loadOrderReceipts() : Promise.resolve([])])
      setEntries(nextEntries); setReceipts(nextReceipts); setDataError(''); setError('')
      return true
    } catch (problem) { setDataError(errorText(problem)); setError(errorText(problem)); return false }
    finally { setLoading(false) }
  }, [kind])
  useEffect(() => {
    void refresh()
    const unregister = registerAdminRefresh(() => refresh(true))
    const client = getSupabaseClient()
    const channel = client.channel(`finance-${workspace}-${kind}`).on('postgres_changes', { event: '*', schema: 'public', table: 'expenses' }, () => void refresh(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payments' }, () => { if (kind === 'income') void refresh(true) }).subscribe()
    const visible = () => { if (document.visibilityState === 'visible') void refresh(true) }
    const timer = window.setInterval(() => { if (document.visibilityState === 'visible') void refresh(true) }, 30000)
    document.addEventListener('visibilitychange', visible)
    return () => { unregister(); window.clearInterval(timer); document.removeEventListener('visibilitychange', visible); void client.removeChannel(channel) }
  }, [kind, refresh, workspace])
  const allowed = (id: string) => branches.some(item => item.id === id) && (branchId === 'all' || branchId === id)
  const scoped = entries.filter(entry => entry.entry_kind === kind && allowed(entry.branch_id))
  const pending = scoped.filter(entry => entry.status === 'pending')
  const approved = scoped.filter(entry => entry.status === 'approved' || (kind === 'expense' && entry.status === 'paid'))
  const branchRecords = scoped.filter(entry => entry.entry_source !== 'admin' && entry.status !== 'draft')
  const manualRecords = scoped.filter(entry => entry.entry_source === 'admin')
  const base = workspace !== 'admin' ? scoped : tab === 'manual' ? manualRecords : branchRecords
  const search = query.trim().toLowerCase()
  const rows = base.filter(entry => (status === 'all' || entry.status === status) && (!from || entry.expense_date >= from) && (!to || entry.expense_date <= to) && (!search || `${entry.title} ${entry.payee_name} ${entry.category} ${entry.document_number} ${entry.finance_data['reference'] ?? ''} ${entry.id}`.toLowerCase().includes(search)))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
  const orderRows = receipts.filter(entry => allowed(entry.branch_id) && (!from || dayKey(new Date(entry.verified_at ?? entry.created_at)) >= from) && (!to || dayKey(new Date(entry.verified_at ?? entry.created_at)) <= to) && (!search || `${entry.order_id} ${entry.external_reference} ${entry.id}`.toLowerCase().includes(search)))
  const orderTab = workspace === 'crm' && kind === 'income' && tab === 'orders'
  const count = orderTab ? orderRows.length : rows.length, pages = Math.max(1, Math.ceil(count / 8)), currentPage = Math.min(page, pages)
  const visibleRows = rows.slice((currentPage - 1) * 8, currentPage * 8), visibleReceipts = orderRows.slice((currentPage - 1) * 8, currentPage * 8)
  const categories = kind === 'income' ? incomeCategories : expenseCategories
  const branchName = (id: string) => branches.find(item => item.id === id)?.name ?? 'Assigned branch'
  const pageReset = () => setPage(1)
  const openingBranch = branchId !== 'all' && canManage(branchId) ? branchId : branches.find(item => canManage(item.id))?.id ?? ''

  function openNew() { setDraft(emptyDraft(openingBranch, kind)); setEditing('new'); setError('') }
  function openEdit(entry: LiveFinanceEntry) { setDraft(draftFrom(entry)); setEditing(entry); setView(null); setError('') }
  async function openView(entry: LiveFinanceEntry) {
    setView(entry); setHistory([]); setError('')
    try { setHistory(await loadFinanceHistory(entry.id)) } catch (problem) { setError(errorText(problem)) }
  }
  useEffect(() => {
    if (!initialId || openedInitial.current === initialId) return
    const entry = entries.find(item => item.id === initialId && item.entry_kind === kind && branches.some(branch => branch.id === item.branch_id))
    if (entry) { openedInitial.current = initialId; void openView(entry) }
  }, [entries, initialId, kind])
  async function submit(event: { preventDefault: () => void }, submitted: boolean) {
    event.preventDefault()
    const value = Number(draft.amount), paid = Number(draft.reported_paid)
    if (!draft.branch_id || !canManage(draft.branch_id) || !Number.isFinite(value) || value <= 0 || !Number.isFinite(paid) || paid < 0 || paid > value) { setError('Choose an authorized branch and enter a valid amount.'); return }
    const item = editing && editing !== 'new' ? editing : null
    setBusy(true); setError('')
    try {
      await saveFinanceEntry({ item_id: item?.id, expected_version: item?.version, branch_id: draft.branch_id, kind, manual: workspace === 'admin', submit: submitted, title: draft.title.trim(), counterparty: draft.payee_name.trim(), document_number: draft.document_number.trim(), reference: draft.reference.trim(), amount_paise: Math.round(value * 100), reported_paid_paise: Math.round(paid * 100), entry_date: draft.expense_date, category: draft.category, description: draft.description.trim(), payment_method: draft.payment_method, payment_date: draft.payment_date }, crypto.randomUUID())
      setEditing(null); setNotice(workspace === 'admin' ? 'Manual entry recorded.' : submitted ? 'Request submitted for Admin review.' : 'Draft saved.'); await refresh(true)
    } catch (problem) { setError(errorText(problem)) } finally { setBusy(false) }
  }
  async function decide() {
    if (!view || !decision || reason.trim().length < 3) { setError('Enter a review reason of at least 3 characters.'); return }
    setBusy(true); setError('')
    try { await reviewFinanceEntry(view, decision, reason.trim()); setView(null); setDecision(null); setReason(''); setNotice(`Request ${decision === 'approve' ? 'approved' : 'rejected'}.`); await refresh(true) }
    catch (problem) { setError(errorText(problem)) } finally { setBusy(false) }
  }
  async function pay() {
    if (!view || payReference.trim().length < 3 || reason.trim().length < 3) { setError('Enter a payment reference and reason of at least 3 characters.'); return }
    setBusy(true); setError('')
    try { await markExpensePaid(view, payMethod, payReference.trim(), reason.trim()); setView(null); setPaying(false); setPayReference(''); setReason(''); setNotice('Expense payment recorded.'); await refresh(true) }
    catch (problem) { setError(errorText(problem)) } finally { setBusy(false) }
  }
  const csv = () => exportCsv(`zippy-${kind}-${workspace}.csv`, ['Reference', 'Branch', 'Date', 'Title', 'Category', 'Counterparty', 'Amount INR', 'Status', 'Document'], rows.map(entry => [entry.id, branchName(entry.branch_id), entry.expense_date, entry.title, entry.category, entry.payee_name, entry.amount_paise / 100, entry.status, entry.document_number ?? '']))
  const label = kind === 'income' ? 'Income' : 'Expenses'
  const adminDataUnavailable = workspace === 'admin' && (loading || !!dataError)
  const statusOptions = workspace === 'admin'
    ? tab === 'manual' ? ['all', 'approved'] : ['all', 'pending', 'approved', 'rejected', ...(kind === 'expense' ? ['paid'] : [])]
    : ['all', 'draft', 'pending', 'approved', 'rejected', ...(kind === 'expense' ? ['paid'] : [])]

  return <div className={`bf-workspace ${workspace === 'crm' ? 'bf-crm' : 'bf-admin'} bf-live`}>
    <header className="bf-heading"><div><span className="bf-eyebrow">{workspace === 'crm' ? 'BRANCH FINANCE' : 'ADMIN FINANCE'}</span><h2>{label}</h2><p>{workspace === 'crm' ? 'Submit branch entries and follow their review status.' : 'Review branch requests and record authorized manual entries.'}</p></div><div className="bf-actions">{workspace === 'crm' && <button type="button" className="bf-button bf-secondary" onClick={() => void refresh()}><Icon name="refresh" size={16} />Refresh</button>}<button type="button" className="bf-button bf-secondary" disabled={adminDataUnavailable} onClick={csv}>Export</button>{!!openingBranch && <button type="button" className="bf-button" disabled={adminDataUnavailable} onClick={openNew}><Icon name="plus" size={16} />Add {kind}</button>}</div></header>
    {kind === 'income' && <p className="bf-context-note">Non-order income is separate from verified order payments. Record each income reference only once.</p>}
    {workspace === 'admin' ? <div className="bf-kind-tabs"><button type="button" aria-pressed={tab === 'requests'} onClick={() => { setTab('requests'); setStatus('all'); pageReset() }}>Branch records <span>{adminDataUnavailable ? '—' : branchRecords.length}</span></button><button type="button" aria-pressed={tab === 'manual'} onClick={() => { setTab('manual'); setStatus('all'); pageReset() }}>Manual entries <span>{adminDataUnavailable ? '—' : manualRecords.length}</span></button></div> : kind === 'income' && <div className="bf-kind-tabs"><button type="button" aria-pressed={tab !== 'orders'} onClick={() => { setTab('requests'); pageReset() }}>Other income</button><button type="button" aria-pressed={tab === 'orders'} onClick={() => { setTab('orders'); pageReset() }}>Order collections · read only</button></div>}
    <div className="bf-metrics"><div><span>Pending review</span><strong>{workspace === 'crm' && loading && crmLoadingValue ? crmLoadingValue : adminDataUnavailable ? '—' : pending.length}</strong><small>{workspace === 'crm' && loading ? '' : adminDataUnavailable ? dataError ? 'Live records unavailable' : 'Loading live records' : amount(pending.reduce((sum, entry) => sum + entry.amount_paise, 0))}</small></div><div><span>Approved {label.toLowerCase()}</span><strong>{workspace === 'crm' && loading && crmLoadingValue ? crmLoadingValue : adminDataUnavailable ? '—' : amount(approved.reduce((sum, entry) => sum + entry.amount_paise, 0))}</strong><small>{adminDataUnavailable ? 'Live totals unavailable' : `${approved.length} approved records`}</small></div><div><span>{workspace === 'crm' ? 'Drafts / corrections' : 'Rejected requests'}</span><strong>{workspace === 'crm' && loading && crmLoadingValue ? crmLoadingValue : adminDataUnavailable ? '—' : scoped.filter(entry => workspace === 'crm' ? ['draft', 'rejected'].includes(entry.status) : entry.status === 'rejected').length}</strong><small>Branch-scoped live records</small></div></div>
    <section className="bf-register" aria-label={`${label} register`}>
      {!orderTab && <div className="bf-status-tabs">{statusOptions.map(value => <button type="button" key={value} aria-pressed={status === value} onClick={() => { setStatus(value); pageReset() }}>{value === 'all' ? 'All statuses' : statusName(value)}</button>)}</div>}
      <div className="bf-toolbar"><label className="bf-search"><Icon name="search" size={16} /><input type="search" placeholder="Search title, document or reference" value={query} onChange={event => { setQuery(event.target.value); pageReset() }} /></label><details className="bf-filters"><summary>Filters</summary><div className="bf-filter-grid">{branches.length > 1 && <label className="bf-field">Branch<select value={branch} onChange={event => { setBranch(event.target.value); pageReset() }}><option value="scope">Current scope</option>{branches.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>}<label className="bf-field">From<input type="date" value={from} max={to || undefined} onChange={event => { setFrom(event.target.value); pageReset() }} /></label><label className="bf-field">Through<input type="date" value={to} min={from || undefined} onChange={event => { setTo(event.target.value); pageReset() }} /></label></div></details><span className="bf-result-count">{count} records</span></div>
      {error && !editing && <p className="bf-error" role="alert">{error}</p>}{notice && <p className="bf-live-notice" role="status">{notice}</p>}{loading && (workspace === 'crm' && crmLoadingFallback ? crmLoadingFallback : <p className="bf-note">Loading finance records…</p>)}
      <div className="bf-rows">{orderTab ? visibleReceipts.map(entry => <article className="bf-row" key={entry.id}><div className="bf-row-primary"><strong>{entry.order_id?.slice(0, 8) ?? 'Order payment'}</strong><small>{branchName(entry.branch_id)} · {entry.external_reference || entry.id.slice(0, 8)}</small></div><div className="bf-row-date"><strong>{displayDate(entry.verified_at ?? entry.created_at)}</strong><small>Verified receipt</small></div><div className="bf-row-amount"><strong>{amount(entry.amount_paise)}</strong><small>{entry.method}</small></div><span className="bf-status bf-status-approved">Recorded</span><span className="bf-readonly-label">Read only</span></article>) : visibleRows.map(entry => <article className="bf-row" key={entry.id}><button type="button" className="bf-row-primary" onClick={() => void openView(entry)}><strong>{entry.title}</strong><small>{branchName(entry.branch_id)} · {entry.payee_name}</small><small>{entry.document_number || entry.id.slice(0, 8)}</small></button><div className="bf-row-date"><strong>{displayDate(entry.expense_date)}</strong><small>{entry.category}</small></div><div className="bf-row-amount"><strong>{amount(entry.amount_paise)}</strong><small>{entry.entry_source === 'system' ? 'System record' : entry.entry_source === 'crm' ? 'Branch request' : 'Admin entry'}</small></div><span className={`bf-status bf-status-${entry.status === 'pending' ? 'submitted' : entry.status === 'paid' ? 'approved' : entry.status}`}>{statusName(entry.status)}</span><button type="button" className="bf-text-button" onClick={() => void openView(entry)}><Icon name="eye" size={16} />View</button></article>)}</div>
      {!count && !loading && <div className="bf-empty"><strong>No matching {label.toLowerCase()} records</strong><p>Check your branch, dates and status filters.</p></div>}
      <footer className="bf-pagination"><span>{count ? `${(currentPage - 1) * 8 + 1}–${Math.min(currentPage * 8, count)} of ${count}` : '0 records'}</span><div><button type="button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</button><span>{currentPage} / {pages}</span><button type="button" disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)}>Next</button></div></footer>
    </section>
    {editing && <Dialog title={`${editing === 'new' ? 'Add' : 'Edit'} ${kind}`} className="bf-dialog" onClose={() => { if (!busy) setEditing(null) }}><form className="bf-form" onSubmit={event => void submit(event, true)}><div className="bf-form-content"><div className="bf-grid"><label className="bf-field">Branch<select required value={draft.branch_id} disabled={editing !== 'new'} onChange={event => setDraft({ ...draft, branch_id: event.target.value })}>{branches.filter(item => canManage(item.id)).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label className="bf-field">Date<input required type="date" max={dayKey()} value={draft.expense_date} onChange={event => setDraft({ ...draft, expense_date: event.target.value })} /></label><label className="bf-field">Title<input required minLength={3} maxLength={120} value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} /></label><label className="bf-field">Category<select value={draft.category} onChange={event => setDraft({ ...draft, category: event.target.value })}>{categories.map(item => <option key={item}>{item}</option>)}</select></label><label className="bf-field">{kind === 'income' ? 'Payer' : 'Payee / vendor'}<input required minLength={2} maxLength={120} value={draft.payee_name} onChange={event => setDraft({ ...draft, payee_name: event.target.value })} /></label><label className="bf-field">Amount ₹<input required type="number" min="0.01" max="1000000" step="0.01" value={draft.amount} onChange={event => setDraft({ ...draft, amount: event.target.value })} /></label><label className="bf-field">Document / invoice number<input required minLength={3} maxLength={100} value={draft.document_number} onChange={event => setDraft({ ...draft, document_number: event.target.value })} /></label><label className="bf-field">{kind === 'income' ? 'Receipt reference' : 'Payment reference, if already paid'}<input required={kind === 'income' || Number(draft.reported_paid) > 0} maxLength={100} value={draft.reference} onChange={event => setDraft({ ...draft, reference: event.target.value })} /></label><label className="bf-field">Already paid / received ₹<input type="number" min="0" step="0.01" value={draft.reported_paid} onChange={event => setDraft({ ...draft, reported_paid: event.target.value })} /></label>{Number(draft.reported_paid) > 0 && <><label className="bf-field">Method<select required value={draft.payment_method} onChange={event => setDraft({ ...draft, payment_method: event.target.value })}><option value="">Choose method</option>{['cash', 'upi', 'card', 'bank_transfer', 'cheque'].map(item => <option key={item} value={item}>{item}</option>)}</select></label><label className="bf-field">Payment date<input required type="date" min={draft.expense_date} max={dayKey()} value={draft.payment_date} onChange={event => setDraft({ ...draft, payment_date: event.target.value })} /></label></>}<label className="bf-field bf-wide">Notes<textarea maxLength={1000} value={draft.description} onChange={event => setDraft({ ...draft, description: event.target.value })} /></label></div><p className="bf-note">Reported payment details are audit information. This form does not create a payment transaction.</p>{error && <p className="bf-error" role="alert">{error}</p>}</div><div className="bf-footer"><button type="button" className="bf-button bf-secondary" disabled={busy} onClick={() => setEditing(null)}>Cancel</button>{workspace === 'crm' && <button type="button" className="bf-button bf-secondary" disabled={busy} onClick={event => void submit(event, false)}>Save draft</button>}<button type="submit" className="bf-button" disabled={busy}>{busy ? 'Saving…' : workspace === 'admin' ? 'Record entry' : 'Submit for review'}</button></div></form></Dialog>}
    {view && !editing && <Dialog title={view.title} className="bf-dialog" onClose={() => { if (!busy) { setView(null); setDecision(null); onCloseInitial?.() } }}><div className="bf-detail-content"><div className="bf-detail-amount"><strong>{amount(view.amount_paise)}</strong><span className={`bf-status bf-status-${view.status === 'pending' ? 'submitted' : view.status}`}>{statusName(view.status)}</span></div><dl className="bf-details"><div><dt>Branch</dt><dd>{branchName(view.branch_id)}</dd></div><div><dt>Date</dt><dd>{displayDate(view.expense_date)}</dd></div><div><dt>Category</dt><dd>{view.category}</dd></div><div><dt>Counterparty</dt><dd>{view.payee_name}</dd></div><div><dt>Document</dt><dd>{view.document_number || '—'}</dd></div><div><dt>Reference</dt><dd>{String(view.finance_data['reference'] || view.payment_reference || '—')}</dd></div><div><dt>Reported paid / received</dt><dd>{amount(Number(view.finance_data['reported_paid_paise'] ?? 0))}</dd></div><div><dt>Payment method</dt><dd>{String(view.finance_data['payment_method'] || view.payment_method || '—')}</dd></div><div className="bf-wide"><dt>Notes</dt><dd>{view.description || '—'}</dd></div>{view.decision_reason && <div className="bf-wide"><dt>Review reason</dt><dd>{view.decision_reason}</dd></div>}</dl><h3>History</h3><ol className="bf-history">{history.map(item => <li key={item.id}><div><strong>{statusName(item.after_status ?? item.action)}</strong><span>{displayDate(item.at)}</span></div><p>{item.actor}{item.before_status ? ` · ${statusName(item.before_status)} → ${statusName(item.after_status ?? '')}` : ''}</p></li>)}</ol>{workspace === 'admin' && view.status === 'pending' && canApprove(view.branch_id) && <div className="bf-review"><h3>Admin decision</h3><div className="bf-actions"><button type="button" className="bf-button" onClick={() => setDecision('approve')}>Approve</button><button type="button" className="bf-button bf-danger" onClick={() => setDecision('reject')}>Reject</button></div>{decision && <><label className="bf-field">Reason<textarea required minLength={3} value={reason} onChange={event => setReason(event.target.value)} /></label><button type="button" className="bf-button" disabled={busy || reason.trim().length < 3} onClick={() => void decide()}>Confirm {decision}</button></>}</div>}{workspace === 'admin' && kind === 'expense' && view.status === 'approved' && canApprove(view.branch_id) && <div className="bf-payment-action"><button type="button" className="bf-button bf-secondary" onClick={() => setPaying(!paying)}>Record paid expense</button>{paying && <div className="bf-grid"><label className="bf-field">Payment method<select value={payMethod} onChange={event => setPayMethod(event.target.value)}>{['cash', 'upi', 'card', 'bank_transfer'].map(item => <option key={item} value={item}>{item}</option>)}</select></label><label className="bf-field">Payment reference<input minLength={3} value={payReference} onChange={event => setPayReference(event.target.value)} /></label><label className="bf-field bf-wide">Reason<textarea minLength={3} value={reason} onChange={event => setReason(event.target.value)} /></label><button type="button" className="bf-button" disabled={busy || payReference.trim().length < 3 || reason.trim().length < 3} onClick={() => void pay()}>Confirm payment record</button></div>}</div>}{error && <p className="bf-error" role="alert">{error}</p>}</div><div className="bf-footer">{workspace === 'crm' && view.entry_source === 'crm' && view.requested_by === crmAccess?.profile && ['draft', 'rejected'].includes(view.status) && <button type="button" className="bf-button bf-secondary" onClick={() => openEdit(view)}>Edit and resubmit</button>}<button type="button" className="bf-button bf-secondary" onClick={() => { setView(null); onCloseInitial?.() }}>Close</button></div></Dialog>}
  </div>
}
