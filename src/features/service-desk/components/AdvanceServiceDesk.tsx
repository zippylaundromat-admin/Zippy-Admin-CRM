import { AdminSkeleton } from '@/components/admin/Primitives'
import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { registerAdminRefresh } from '@/features/admin/context/adminRefreshRegistry'
import { Dialog } from '@/components/admin/AdminDialog'
import { PageHeading, Panel, SearchBox, StatusBadge } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { dayKey, displayDate, money } from '@/utils/date'
import { getSupabaseClient } from '@/lib/supabase/client'
import {
  advanceBalance, advancePaise, advanceRupees, readAdvanceWorkspace,
  recordAdvanceRepayment, reviewAdvance,
  type AdvanceRow, type AdvanceWorkspace,
} from '../data/advancesRepository'
import '../styles/advance-service-desk.css'

const statusLabel = (status: string) => status[0]!.toUpperCase() + status.slice(1)

export function AdvanceServiceDesk({ selectedId, onOpen, onClose, embedded = false }: { selectedId?: string; onOpen: (id: string) => void; onClose: () => void; embedded?: boolean }) {
  const admin = useAdmin()
  const [workspace, setWorkspace] = useState<AdvanceWorkspace>({ advances: [], repayments: [], people: [] })
  const [loading, setLoading] = useState(true), [error, setError] = useState('')
  const [search, setSearch] = useState(''), [status, setStatus] = useState('all')
  const reload = useCallback(async () => {
    try { setWorkspace(await readAdvanceWorkspace(admin.branchId)); setError(''); return true }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to load salary advances.'); return false }
    finally { setLoading(false) }
  }, [admin.branchId])
  useEffect(() => {
    setLoading(true)
    const unregister = registerAdminRefresh(reload)
    void reload()
    const client = getSupabaseClient()
    const channel = client.channel('admin-salary-advances')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'salary_advances' }, () => { void reload() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'salary_advance_repayments' }, () => { void reload() })
      .subscribe()
    const onFocus = () => { void reload() }
    window.addEventListener('focus', onFocus)
    const interval = window.setInterval(() => { if (!document.hidden) void reload() }, 30000)
    return () => { unregister(); window.clearInterval(interval); window.removeEventListener('focus', onFocus); void client.removeChannel(channel) }
  }, [reload])
  const people = new Map(workspace.people.map(row => [row.id, row]))
  const branchName = (id: string) => admin.state.branches.find(row => row.id === id)?.name ?? 'Branch'
  const scoped = workspace.advances.filter(row => admin.branchId === 'all' || row.branch_id === admin.branchId)
  const rows = scoped.filter(row => (status === 'all' || row.status === status) && `${people.get(row.staff_id)?.full_name ?? ''} ${branchName(row.branch_id)} ${row.reason}`.toLowerCase().includes(search.trim().toLowerCase()))
  const selected = scoped.find(row => row.id === selectedId)
  return <>
    {!embedded && <><AdminBackButton to="/service-desk">Back to Service desk</AdminBackButton><PageHeading eyebrow="STAFF REQUESTS" title="Salary advances" description="Rider requests, approval decisions, disbursements and repayment history from Supabase." /></>}
    <Panel title="Advance requests" description={`${scoped.length} requests · ${scoped.filter(row => row.status === 'pending').length} pending`}>
      <div className="advance-filters"><SearchBox label="Search advances" value={search} onChange={setSearch} placeholder="Search rider, branch or reason…" /><label>Status<select value={status} onChange={event => setStatus(event.target.value)}><option value="all">All statuses</option>{(['pending', 'approved', 'rejected', 'disbursed', 'settled'] as const).map(value => <option key={value} value={value}>{statusLabel(value)}</option>)}</select></label></div>
      <div className="advance-table-wrap"><table className="advance-table"><thead><tr><th>Rider</th><th>Branch</th><th>Requested</th><th>EMI plan</th><th>Submitted</th><th>Status</th><th>Details</th></tr></thead><tbody>{rows.map(row => <tr key={row.id}>
        <td><strong>{people.get(row.staff_id)?.full_name ?? 'Rider'}</strong><small>{people.get(row.staff_id)?.phone_e164 ?? ''}</small></td><td>{branchName(row.branch_id)}</td><td>{money(advanceRupees(row.requested_amount_paise))}</td><td>{row.repayment_months} months</td><td>{displayDate(row.created_at)}</td><td><StatusBadge status={statusLabel(row.status)} /></td><td><button type="button" className="advance-view" onClick={() => onOpen(row.id)}>View</button></td>
      </tr>)}</tbody></table></div>
      {loading && <AdminSkeleton variant="table" />}
      {error && <p className="admin-form-error advance-empty" role="alert">{error}</p>}
      {!loading && !error && !rows.length && <p className="advance-empty">No salary advance requests match this view.</p>}
      {!loading && selectedId && !selected && <p className="advance-empty" role="status">This advance is unavailable in the selected branch.</p>}
    </Panel>
    {selected && <AdvanceDetail key={selected.id} row={selected} workspace={workspace} person={people.get(selected.staff_id)?.full_name ?? 'Rider'} branch={branchName(selected.branch_id)} onClose={onClose} onChanged={reload} />}
  </>
}

function AdvanceDetail({ row, workspace, person, branch, onClose, onChanged }: { row: AdvanceRow; workspace: AdvanceWorkspace; person: string; branch: string; onClose: () => void; onChanged: () => Promise<boolean> }) {
  const [approvedAmount, setApprovedAmount] = useState(advanceRupees(row.requested_amount_paise))
  const [reason, setReason] = useState(''), [reference, setReference] = useState('')
  const [disbursementMethod, setDisbursementMethod] = useState<'cash' | 'online'>('cash')
  const [disbursementDate, setDisbursementDate] = useState(dayKey())
  const [disbursementAmount, setDisbursementAmount] = useState(advanceRupees(row.approved_amount_paise ?? 0))
  const [repaymentAmount, setRepaymentAmount] = useState(0)
  const [method, setMethod] = useState<'cash' | 'bank_transfer'>('cash')
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [message, setMessage] = useState('')
  const payments = workspace.repayments.filter(item => item.advance_id === row.id)
  const balance = advanceBalance(row, workspace.repayments)
  const approved = row.approved_amount_paise ?? 0
  const emi = approved ? Math.ceil(approved / row.repayment_months) : 0
  async function act(action: 'approve' | 'reject' | 'disburse' | 'repay') {
    setBusy(true); setError(''); setMessage('')
    try {
      if (action === 'approve' || action === 'reject') await reviewAdvance(row, action, reason, action === 'approve' ? advancePaise(approvedAmount) : undefined)
      if (action === 'disburse') await reviewAdvance(row, 'disburse', 'Disbursement recorded', undefined, { method: disbursementMethod, date: disbursementDate, amountPaise: advancePaise(disbursementAmount) })
      if (action === 'repay') await recordAdvanceRepayment(row, advancePaise(repaymentAmount), method, reference.trim(), 'Advance repayment recorded')
      setMessage(action === 'approve' ? 'Advance approved.' : action === 'reject' ? 'Advance rejected.' : action === 'disburse' ? 'Disbursement recorded.' : 'Repayment recorded.')
      setReference(''); setReason(''); setRepaymentAmount(0)
      await onChanged()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The advance action could not be saved.') }
    finally { setBusy(false) }
  }
  function submit(event: FormEvent, action: 'approve' | 'reject' | 'disburse' | 'repay') { event.preventDefault(); void act(action) }
  return <Dialog title="Salary advance" onClose={onClose} className="admin-dialog advance-dialog"><div className="admin-dialog-body">
    <div className="advance-detail-heading"><div><strong>{person}</strong><span>{branch} · Requested {displayDate(row.created_at)}</span></div><StatusBadge status={statusLabel(row.status)} /></div>
    <dl className="advance-facts"><div><dt>Requested amount</dt><dd>{money(advanceRupees(row.requested_amount_paise))}</dd></div><div><dt>Repayment plan</dt><dd>{row.repayment_months} monthly installments</dd></div><div><dt>Reason</dt><dd>{row.reason}</dd></div>{row.approved_amount_paise !== null && <div><dt>Approved amount</dt><dd>{money(advanceRupees(approved))}</dd></div>}{row.decision_reason && <div><dt>Decision reason</dt><dd>{row.decision_reason}</dd></div>}{row.reviewed_at && <div><dt>Reviewed</dt><dd>{displayDate(row.reviewed_at)}</dd></div>}{row.disbursed_at && <div><dt>Disbursed</dt><dd>{displayDate(row.disbursement_date ?? row.disbursed_at)} · {row.disbursement_method === 'online' ? 'Online' : row.disbursement_method === 'cash' ? 'Cash' : 'Legacy'} · {money(advanceRupees(row.disbursement_amount_paise ?? approved))}</dd></div>}</dl>
    {row.status === 'pending' && <section className="advance-section"><h3>Review request</h3><label className="aop-field"><span>Decision reason</span><textarea required minLength={3} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} /></label><label className="aop-field"><span>Approved amount · INR</span><input type="number" min="0.01" max={advanceRupees(row.requested_amount_paise)} step="0.01" value={approvedAmount} onChange={event => setApprovedAmount(Number(event.target.value))} /></label><div className="advance-actions"><Button variant="secondary" disabled={busy || reason.trim().length < 3} onClick={() => void act('reject')}>Reject</Button><Button disabled={busy || reason.trim().length < 3 || approvedAmount <= 0 || approvedAmount > advanceRupees(row.requested_amount_paise)} onClick={() => void act('approve')}>Approve</Button></div></section>}
    {row.status === 'approved' && <form className="advance-section" onSubmit={event => submit(event, 'disburse')}><h3>Record payment to rider</h3><p className="aop-note">Record the completed payment. This action does not send money.</p><div className="advance-input-grid"><label className="aop-field"><span>Payment method</span><select value={disbursementMethod} onChange={event => setDisbursementMethod(event.target.value as 'cash' | 'online')}><option value="cash">Cash</option><option value="online">Online</option></select></label><label className="aop-field"><span>Payment date</span><input required type="date" max={dayKey()} value={disbursementDate} onChange={event => setDisbursementDate(event.target.value)} /></label><label className="aop-field"><span>Amount · INR</span><input required type="number" min="0.01" step="0.01" value={disbursementAmount} onChange={event => setDisbursementAmount(Number(event.target.value))} /></label></div><div className="advance-actions"><Button disabled={busy || !disbursementDate || disbursementDate > dayKey() || advancePaise(disbursementAmount) !== approved || approved <= 0} type="submit">Save</Button></div></form>}
    {(row.status === 'disbursed' || row.status === 'settled') && <section className="advance-section"><h3>EMI and repayment</h3><div className="advance-emi"><span>Approved {money(advanceRupees(approved))}</span><span>Up to {money(advanceRupees(emi))} × {row.repayment_months} months</span><strong>{money(advanceRupees(balance))} remaining</strong></div>{row.status === 'disbursed' && <form onSubmit={event => submit(event, 'repay')}><div className="advance-input-grid"><label className="aop-field"><span>Repayment amount · INR</span><input required type="number" min="0.01" max={advanceRupees(balance)} step="0.01" value={repaymentAmount || ''} onChange={event => setRepaymentAmount(Number(event.target.value))} /></label><label className="aop-field"><span>Payment method</span><select value={method} onChange={event => setMethod(event.target.value as 'cash' | 'bank_transfer')}><option value="cash">Cash</option><option value="bank_transfer">Online</option></select></label><label className="aop-field"><span>Actual payment reference</span><input required minLength={3} maxLength={120} value={reference} onChange={event => setReference(event.target.value)} /></label></div><div className="advance-actions"><Button type="submit" disabled={busy || advancePaise(repaymentAmount) <= 0 || advancePaise(repaymentAmount) > balance || reference.trim().length < 3}>Record repayment</Button></div></form>}</section>}
    {!!payments.length && <section className="advance-section"><h3>Repayment history</h3><div className="advance-history"><table><thead><tr><th>Date</th><th>Method</th><th>Amount</th><th>Reference</th></tr></thead><tbody>{payments.map(payment => <tr key={payment.id}><td>{displayDate(payment.repaid_at)}</td><td>{payment.method === 'bank_transfer' ? 'Online' : statusLabel(payment.method)}</td><td>{payment.method === 'reversal' ? '−' : ''}{money(advanceRupees(payment.amount_paise))}</td><td>{payment.reference ?? (payment.salary_statement_id ? 'Salary deduction' : '—')}</td></tr>)}</tbody></table></div></section>}
    {error && <p className="admin-form-error" role="alert">{error}</p>}{message && <p className="advance-success" role="status">{message}</p>}
    <div className="admin-form-actions"><Button variant="secondary" onClick={onClose}>Close</Button></div>
  </div></Dialog>
}
