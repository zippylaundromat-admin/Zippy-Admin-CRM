import { adminFinanceEvent, adminFinanceStatusClass, adminFinanceStatus, canReviewBranchRequest, isBranchFinanceRequest } from './presentation'
import { useState } from 'react'
import { Dialog } from '@/components/ui/Dialog'
import { displayDate, money } from '@/utils/date'
import { AttachmentList, AttachmentPreview } from '@/features/branch-finance/AttachmentPreview'
import { reviewFinanceEntry } from '@/features/branch-finance/store'
import { type FinanceAttachment, type FinanceContext, type FinanceEntry } from '@/features/branch-finance/types'

export function AdminFinanceDecision({ entry, context, decision, onClose, onSuccess }: {
  entry: FinanceEntry; context: FinanceContext; decision: 'Approved' | 'Rejected'; onClose: () => void; onSuccess: (message: string) => void
}) {
  const [reason, setReason] = useState(''), [error, setError] = useState(''), [preview, setPreview] = useState<FinanceAttachment | null>(null)
  const approving = decision === 'Approved', label = entry.kind === 'income' ? 'income' : 'expense'
  function confirm() {
    if (!canReviewBranchRequest(entry)) { setError('Only pending branch requests can be reviewed.'); return }
    const problem = reviewFinanceEntry(entry.id, entry.version, decision, reason, context)
    if (problem) { setError(problem); return }
    onSuccess(`${label === 'income' ? 'Income' : 'Expense'} ${decision.toLowerCase()}. Decision and reason recorded.`); onClose()
  }
  return <><Dialog title={`${approving ? 'Approve' : 'Reject'} ${label}`} className="bf-dialog bf-admin af-decision" onClose={onClose}>
    <div className="bf-detail-content"><div className="af-decision-summary"><div><strong>{entry.title}</strong><small>{entry.id}</small></div><strong>{money(entry.amount)}</strong></div>
      <dl className="bf-details"><div><dt>Branch</dt><dd>{context.branches.find(branch => branch.id === entry.branchId)?.name ?? entry.branchId}</dd></div><div><dt>Submitting staff</dt><dd>{entry.staffName || 'Not recorded'}</dd></div><div><dt>Entry date</dt><dd>{displayDate(entry.date)}</dd></div><div><dt>Current status</dt><dd>{adminFinanceStatus(entry)}</dd></div></dl>
      <details className="af-decision-files"><summary>Submitted attachments · {entry.attachments.length}</summary>{entry.attachments.length ? <AttachmentList files={entry.attachments} onPreview={setPreview} /> : <p className="bf-note">No attachment was supplied.</p>}</details>
      <label className="bf-field">{approving ? 'Approval' : 'Rejection'} reason<textarea autoFocus required minLength={5} maxLength={1000} rows={4} value={reason} onChange={event => { setReason(event.target.value); setError('') }} placeholder={approving ? 'Explain why this request is approved.' : 'Explain what needs to be corrected before resubmission.'} /></label>
      {!canReviewBranchRequest(entry) && <p className="bf-error" role="status">This request is no longer awaiting review. Open its approval history for the latest decision.</p>}{error && <p className="bf-error" role="alert">{error}</p>}
    </div><footer className="bf-footer"><button type="button" className="bf-button bf-secondary" onClick={onClose}>Cancel</button><button type="button" className={`bf-button ${approving ? '' : 'bf-danger'}`} disabled={reason.trim().length < 5 || !canReviewBranchRequest(entry)} onClick={confirm}>{approving ? 'Approve' : 'Reject'} {label}</button></footer>
  </Dialog>{preview && <AttachmentPreview file={preview} crm={false} onClose={() => setPreview(null)} />}</>
}
export function AdminFinanceHistory({ entry, onClose }: { entry: FinanceEntry; onClose: () => void }) {
  return <Dialog title={`${entry.id} · ${isBranchFinanceRequest(entry) ? 'Approval' : 'Entry'} history`} className="bf-dialog bf-admin" onClose={onClose}><div className="bf-detail-heading"><div><h3>{entry.title || 'Untitled draft'}</h3><span>Submissions, decisions and recorded payments</span></div><span className={`bf-status bf-status-${adminFinanceStatusClass(entry)}`}>{adminFinanceStatus(entry)}</span></div><div className="bf-detail-content"><ol className="bf-history">{[...entry.history].reverse().map(event => <li key={event.id}><div><strong>{adminFinanceEvent(entry, event).action}</strong><span>Revision {event.version}</span></div><p>{adminFinanceEvent(entry, event).reason}</p><small>{event.actor} · {event.workspace} · {new Date(event.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</small></li>)}</ol>{!entry.history.length && <p className="bf-note">No history recorded yet.</p>}</div><footer className="bf-footer"><button type="button" className="bf-button bf-secondary" onClick={onClose}>Close</button></footer></Dialog>
}
