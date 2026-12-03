import { statusLabel, type FinanceEntry } from '@/features/branch-finance/types'
export function isBranchFinanceRequest(entry: FinanceEntry) {
  const origin = entry.history.find(event => ['Draft saved', 'Submitted', 'Imported'].includes(event.action))
  return origin?.workspace === 'CRM'
}
export function canReviewBranchRequest(entry: FinanceEntry) { return isBranchFinanceRequest(entry) && entry.status === 'Submitted' }
export function adminFinanceStatus(entry: FinanceEntry) {
  if (isBranchFinanceRequest(entry)) return statusLabel(entry.status)
  if (entry.status === 'Submitted' || entry.status === 'Approved') return 'Recorded'
  return entry.status === 'Rejected' ? 'Needs correction' : 'Draft'
}
export function adminFinanceStatusClass(entry: FinanceEntry) {
  return !isBranchFinanceRequest(entry) && entry.status === 'Submitted' ? 'approved' : entry.status.toLowerCase()
}
export function adminFinanceEvent(entry: FinanceEntry, event: FinanceEntry['history'][number]) {
  if (!isBranchFinanceRequest(entry) && event.workspace === 'Admin' && event.action === 'Submitted') return { action: 'Entry recorded', reason: event.reason.replace('submitted for Admin review.', 'recorded by Admin.').replace('awaiting review.', 'recorded by Admin.') }
  return { action: event.action, reason: event.reason }
}
