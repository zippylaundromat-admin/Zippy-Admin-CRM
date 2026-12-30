import { useEffect, useState, type FormEvent } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { registerAdminRefresh } from '@/features/admin/context/adminRefreshRegistry'
import { AdminSkeleton, Avatar, Panel, SearchBox, StatusBadge } from '@/components/admin/Primitives'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { displayDate } from '@/utils/date'
import { requiredKycDocuments } from '../data/kycDocuments'
import { readRiderKycRecords, reviewRiderKycDocument, subscribeToRiderKyc } from '../data/kycRepository'
import type { DeskRecord, KycDocument, KycStatus } from '../types'
import '../styles/kyc-verification.css'
import '@/features/admin/operations/operations.css'

export function KycVerification({ selectedId, onOpen, onClose }: { selectedId: string | undefined; onOpen: (id: string) => void; onClose: () => void }) {
  const admin = useAdmin()
  const [kycRecords, setKycRecords] = useState<DeskRecord[]>([]), [loading, setLoading] = useState(true), [loadError, setLoadError] = useState('')
  const [status, setStatus] = useState<KycStatus>('Pending'), [query, setQuery] = useState(''), [position, setPosition] = useState({ key: '', page: 1 })
  useEffect(() => {
    let active = true
    const reload = async () => {
      try {
        const rows = await readRiderKycRecords(admin.branchId)
        if (active) { setKycRecords(rows); setLoadError('') }
        return true
      } catch (error) {
        if (active) setLoadError(error instanceof Error ? error.message : 'Rider KYC submissions could not be loaded.')
        return false
      } finally { if (active) setLoading(false) }
    }
    setLoading(true)
    const unregister = registerAdminRefresh(reload)
    void reload()
    const unsubscribe = subscribeToRiderKyc(() => { void reload() })
    return () => { active = false; unregister(); unsubscribe() }
  }, [admin.branchId, admin.state.branches])
  const scoped = kycRecords.filter(record => admin.branchId === 'all' || record.branchId === admin.branchId)
  const branchName = (id: string) => admin.state.branches.find(branch => branch.id === id)?.name ?? id
  const rows = scoped.filter(record => record.status === status && `${record.id} ${record.person} ${record.personId} ${branchName(record.branchId)} ${record.documents?.map(document => document.kind).join(' ') ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()))
  const key = `${admin.branchId}-${status}-${query}`, size = 5, pages = Math.max(1, Math.ceil(rows.length / size)), page = Math.min(position.key === key ? position.page : 1, pages)
  const selected = scoped.find(record => record.id === selectedId)
  return <><Panel title="KYC Verification" description="Rider-uploaded Aadhaar, PAN, Driving License, address proof and electricity bill." className="desk-kyc">
    <div className="kyc-status-tabs" role="group" aria-label="KYC verification status">{(['Pending', 'Approved', 'Rejected'] as const).map(value => <button type="button" key={value} aria-pressed={status === value} onClick={() => setStatus(value)}>{value}<span>{scoped.filter(record => record.status === value).length}</span></button>)}</div>
    <div className="kyc-search"><SearchBox label="Search rider KYC" placeholder="Search rider, branch or KYC reference…" value={query} onChange={setQuery} /><span aria-live="polite">{rows.length} submissions</span></div>
    <div className="kyc-column-labels" aria-hidden="true"><span>Rider / branch</span><span>Documents</span><span>Last upload</span><span>Status</span><span>Action</span></div>
    <div className="kyc-submissions" role="region" aria-label={`${status} rider KYC submissions`}>{rows.slice((page - 1) * size, page * size).map(record => {
      const documents = record.documents ?? [], uploadedAt = [...documents].sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt))[0]?.uploadedAt
      const rejection = documents.find(document => document.status === 'Rejected')
      return <article className="kyc-submission" key={record.id}>
        <div className="kyc-rider"><Avatar name={record.person} /><div><button type="button" onClick={() => onOpen(record.id)}>{record.person}</button><small>{record.personId} · {branchName(record.branchId)} · {record.facts.find(([key]) => key === 'Mobile')?.[1]}</small></div></div>
        <div className="kyc-file-count"><strong>{requiredKycDocuments.filter(kind => documents.some(document => document.kind === kind)).length} / {requiredKycDocuments.length} documents</strong><small>{rejection ? `${rejection.kind} rejected` : `${documents.filter(document => document.status === 'Approved').length} approved`}</small></div>
        <div className="kyc-upload-date"><strong>{uploadedAt ? displayDate(uploadedAt, true) : 'Not uploaded'}</strong><small>{record.facts.find(([key]) => key === 'Mobile')?.[1]}</small></div>
        <StatusBadge status={record.status} /><button type="button" className="kyc-review-button" aria-label={`View documents for ${record.person}`} onClick={() => onOpen(record.id)}><Icon name="eye" size={16} />{record.status === 'Pending' ? 'Review' : 'View'}</button>
      </article>
    })}</div>
    {loading && <AdminSkeleton variant="table" rows={4} />}
    {loadError && <div className="kyc-empty" role="alert"><Icon name="shield" size={28} /><strong>Unable to load KYC submissions</strong><p>{loadError}</p></div>}
    {!loading && !loadError && !rows.length && <div className="kyc-empty"><Icon name="shield" size={28} /><strong>No {status.toLowerCase()} submissions</strong><p>Try another branch, status or rider search.</p></div>}
    <footer className="kyc-pagination"><span aria-live="polite">{rows.length ? `${(page - 1) * size + 1}–${Math.min(page * size, rows.length)} of ${rows.length}` : '0 results'}</span><div><button type="button" disabled={page === 1} onClick={() => setPosition({ key, page: page - 1 })}>Previous</button><span>{page} / {pages}</span><button type="button" disabled={page === pages} onClick={() => setPosition({ key, page: page + 1 })}>Next</button></div></footer>
  </Panel>{selectedId && !selected && <p className="admin-callout" role="status">This KYC submission is unavailable in the selected branch. <button type="button" className="admin-text-button" onClick={onClose}>Return to KYC Verification</button></p>}{selected && <KycReviewDialog key={selected.id} record={selected} onClose={onClose} />}</>
}

function KycReviewDialog({ record, onClose }: { record: DeskRecord; onClose: () => void }) {
  const admin = useAdmin(), documents = record.documents ?? []
  const [documentId, setDocumentId] = useState(() => documents.find(document => document.status === 'Rejected')?.id ?? documents.find(document => document.status === 'Pending')?.id ?? documents[0]?.id ?? '')
  const [view, setView] = useState<'documents' | 'history'>('documents'), [rejecting, setRejecting] = useState(false), [reason, setReason] = useState(''), [error, setError] = useState(''), [message, setMessage] = useState('')
  const [compare, setCompare] = useState(false), [previousIndex, setPreviousIndex] = useState(0), [saving, setSaving] = useState(false)
  const [loadedId, setLoadedId] = useState(''), [previewError, setPreviewError] = useState(false), [expanded, setExpanded] = useState(false)
  const document = documents.find(item => item.id === documentId)
  const branch = admin.state.branches.find(item => item.id === record.branchId)?.name ?? record.branchId
  function select(next: KycDocument) { setCompare(false); setPreviousIndex(0); setDocumentId(next.id); setView('documents'); setRejecting(false); setReason(''); setError(''); setMessage(''); if (next.id !== documentId) { setLoadedId(''); setPreviewError(false) } setExpanded(false) }
  async function approve() {
    if (!document || loadedId !== document.id) { setError('Wait for the document preview to load before approving.'); return }
    setSaving(true)
    const problem = await reviewRiderKycDocument(document.id, 'Approved', '')
    setSaving(false); setError(problem ?? ''); if (!problem) setMessage(`${document.kind} approved.`)
  }
  async function reject(event: FormEvent) {
    event.preventDefault()
    if (!document) return
    setSaving(true)
    const problem = await reviewRiderKycDocument(document.id, 'Rejected', reason)
    setSaving(false); setError(problem ?? ''); if (!problem) { setRejecting(false); setReason(''); setMessage(`${document.kind} rejected. Reason recorded.`) }
  }
  const history = [...record.history].sort((a, b) => b.at.localeCompare(a.at))
  return <Dialog title="Rider KYC verification" className="kyc-review-dialog" onClose={onClose}>
    <div className="kyc-review-profile"><Avatar name={record.person} /><div><strong>{record.person}</strong><small>{record.facts.find(([key]) => key === 'Mobile')?.[1]} · {branch}</small></div><StatusBadge status={record.status} /></div>
    <div className="kyc-review-tabs" role="group" aria-label="KYC detail view"><button type="button" aria-pressed={view === 'documents'} onClick={() => setView('documents')}>Documents <span>{documents.length} / {requiredKycDocuments.length}</span></button><button type="button" aria-pressed={view === 'history'} onClick={() => setView('history')}>Verification history <span>{history.length}</span></button></div>
    {view === 'history' ? <div className="kyc-history"><h3>Verification history</h3>{history.length ? <ol>{history.map((event, index) => <li key={`${event.at}-${index}`}><div><StatusBadge status={event.status} /><small>{new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(new Date(event.at))} IST</small></div><p>{event.note}</p><strong>{event.actor}</strong></li>)}</ol> : <p>No verification decisions recorded.</p>}</div> : <div className={`kyc-review-workspace ${expanded ? 'is-expanded' : ''}`}>
      <nav className="kyc-document-nav" aria-label="Uploaded rider documents">{requiredKycDocuments.map(kind => {
        const file = documents.find(item => item.kind === kind)
        return <button type="button" key={kind} disabled={!file} aria-pressed={file?.id === documentId} onClick={() => { if (file) select(file) }}><Icon name="receipt" size={17} /><span><strong>{kind}</strong>{file ? <StatusBadge status={file.status} /> : <small>Not uploaded</small>}</span></button>
      })}</nav>
      <section className="kyc-document-panel" aria-label="Document preview and decision">{document ? <>
        <header><div><h3>{document.kind}</h3><p>{document.fileName}</p></div><button type="button" className="kyc-expand-button" aria-pressed={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? 'Compact preview' : 'Enlarge preview'}</button></header>
        <div className="kyc-preview" hidden={compare && !!document.previousVersions?.length}>{!document.previewUrl || previewError ? <p role="alert">This secure document preview could not load. Do not approve an unreadable document.</p> : document.mimeType === 'application/pdf' ? <iframe key={document.id} src={document.previewUrl} title={`${document.kind} uploaded by ${record.person}`} onLoad={() => { setLoadedId(document.id); setPreviewError(false) }} /> : <img key={document.id} src={document.previewUrl} alt={`${document.kind} uploaded by ${record.person}`} onLoad={() => { setLoadedId(document.id); setPreviewError(false) }} onError={() => { setLoadedId(''); setPreviewError(true) }} />}</div>
        <dl className="kyc-document-meta"><div><dt>Uploaded by</dt><dd>{document.uploadedBy}</dd></div><div><dt>Uploaded</dt><dd>{displayDate(document.uploadedAt)}</dd></div><div><dt>Rider mobile</dt><dd>{record.facts.find(([key]) => key === 'Mobile')?.[1] ?? 'Not provided'}</dd></div><div><dt>Verification</dt><dd><StatusBadge status={document.status} /></dd></div></dl>
        <div className="aop-inline"><span className="aop-note">Version {document.version ?? 1}</span>{!!document.previousVersions?.length && <button type="button" className="admin-text-button" onClick={() => setCompare(value => !value)}>{compare ? 'Hide comparison' : 'Compare previous file'}</button>}</div>
        {compare && !!document.previousVersions?.length && <div className="aop-inset"><label className="aop-field"><span>Previous version</span><select value={previousIndex} onChange={event => setPreviousIndex(Number(event.target.value))}>{document.previousVersions.map((previous, index) => <option key={index} value={index}>Version {previous.version ?? index + 1} · {previous.status}</option>)}</select></label><div className="aop-compare"><figure>{document.previousVersions[previousIndex]?.mimeType === 'application/pdf' ? <iframe src={document.previousVersions[previousIndex]?.previewUrl} title="Previous KYC PDF" /> : <img src={document.previousVersions[previousIndex]?.previewUrl} alt="Previous KYC submission" />}<figcaption className="aop-note">Previous · {document.previousVersions[previousIndex]?.rejectionReason || document.previousVersions[previousIndex]?.status}</figcaption></figure><figure>{document.mimeType === 'application/pdf' ? <iframe src={document.previewUrl} title="Current KYC PDF" /> : <img src={document.previewUrl} alt="Current KYC submission" />}<figcaption className="aop-note">Current · version {document.version ?? 1}</figcaption></figure></div></div>}
        {document.rejectionReason && <div className="kyc-rejection"><strong>Rejection reason</strong><p>{document.rejectionReason}</p></div>}
        {(document.status === 'Pending' || document.status === 'Approved') && !rejecting && <div className="kyc-document-actions">{document.status === 'Pending' && <button type="button" className="kyc-approve" disabled={saving || loadedId !== document.id || previewError} onClick={approve}><Icon name="checkCircle" size={16} />Approve document</button>}<button type="button" className="kyc-reject" disabled={saving} onClick={() => { setRejecting(true); setError(''); setMessage('') }}>{document.status === 'Approved' ? 'Reject after approval' : 'Reject document'}</button></div>}
        {rejecting && (document.status === 'Pending' || document.status === 'Approved') && <form className="kyc-reject-form" onSubmit={reject}><label htmlFor="kyc-rejection-reason">Rejection reason<textarea id="kyc-rejection-reason" autoFocus required minLength={5} maxLength={1000} value={reason} onChange={event => setReason(event.target.value)} placeholder="Explain what is missing, unreadable or inconsistent." /></label><div><button type="button" className="kyc-review-button" disabled={saving} onClick={() => { setRejecting(false); setReason(''); setError('') }}>Cancel</button><button type="submit" className="kyc-reject" disabled={saving}>{saving ? 'Saving…' : 'Reject and record reason'}</button></div></form>}
        {error && <p className="kyc-error" role="alert">{error}</p>}{message && <p className="kyc-success" role="status">{message}</p>}
      </> : <div className="kyc-empty"><Icon name="receipt" size={26} /><p>No documents have been uploaded.</p></div>}</section>
    </div>}
    <footer className="kyc-review-footer"><span>Private Supabase documents · rider uploads update live</span><Button variant="secondary" onClick={onClose}>Close</Button></footer>
  </Dialog>
}
