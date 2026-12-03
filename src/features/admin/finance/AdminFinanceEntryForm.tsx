import { useRef, useState, type FormEvent } from 'react'
import { Dialog } from '@/components/ui/Dialog'
import { Icon } from '@/components/ui/Icon'
import { dayKey, money } from '@/utils/date'
import { AttachmentList, AttachmentPreview } from '@/features/branch-finance/AttachmentPreview'
import { readAttachment, attachmentsTotalBytes } from '@/features/branch-finance/attachments'
import { saveFinanceEntry } from '@/features/branch-finance/store'
import { expenseCategories, incomeCategories, paymentModes, paymentLabel, type FinanceAttachment, type FinanceContext, type FinanceEntry } from '@/features/branch-finance/types'
export function AdminFinanceEntryForm({ initial, context, onClose, onSaved, branchRequest = false }: { initial: FinanceEntry; context: FinanceContext; branchRequest?: boolean; onClose: () => void; onSaved: (message: string) => void }) {
  const [draft, setDraft] = useState<FinanceEntry>(() => structuredClone(initial)), [tab, setTab] = useState('entry'), [error, setError] = useState(''), [busy, setBusy] = useState(false), [preview, setPreview] = useState<FinanceAttachment | null>(null)
  const fileInput = useRef<HTMLInputElement>(null), crm = context.workspace === 'CRM', income = draft.kind === 'income'
  const staff = context.staff.filter(person => person.branchId === draft.branchId && person.active)
  function update<K extends keyof FinanceEntry>(key: K, value: FinanceEntry[K]) { setDraft(old => ({ ...old, [key]: value })); setError('') }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const submit = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('data-action') === 'submit'
    if (busy) return
    if (submit) {
      const invalid = Array.from(event.currentTarget.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input,select,textarea')).find(field => !field.checkValidity())
      if (invalid) { setTab(invalid.closest<HTMLElement>('[data-section]')?.dataset['section'] ?? 'entry'); setError('Complete the required fields before submitting.'); requestAnimationFrame(() => invalid.reportValidity()); return }
    }
    const problem = saveFinanceEntry(draft, submit, context)
    if (problem) { setError(problem); return }
    onSaved(submit ? branchRequest ? 'Branch request resubmitted for review.' : `${income ? 'Income' : 'Expense'} entry recorded.` : 'Draft saved.'); onClose()
  }
  async function addFiles(list: FileList | null) {
    if (!list?.length || busy) return
    const files = Array.from(list)
    if (files.length + draft.attachments.length > 4 || files.reduce((sum, file) => sum + file.size, 0) + draft.attachments.reduce((sum, file) => sum + file.size, 0) > attachmentsTotalBytes) { setError('Use up to four files with a combined size of 3 MB.'); if (fileInput.current) fileInput.current.value = ''; return }
    setBusy(true); setError('')
    try {
      const added = await Promise.all(files.map(readAttachment))
      const existing = new Set(draft.attachments.map(file => `${file.name}:${file.size}`))
      if (added.some(file => existing.has(`${file.name}:${file.size}`)) || new Set(added.map(file => `${file.name}:${file.size}`)).size !== added.length) throw new Error('One of these files is already attached. Choose a different file.')
      setDraft(old => ({ ...old, attachments: [...old.attachments, ...added] }))
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'Could not read the selected attachments.') }
    finally { setBusy(false); if (fileInput.current) fileInput.current.value = '' }
  }
  return <><Dialog title={`${initial.version ? 'Edit' : 'New'} ${income ? 'income' : 'expense'}`} className={`bf-dialog af-popup ${crm ? 'bf-crm' : 'bf-admin'}`} onClose={() => { if (!busy) onClose() }}><form className="bf-form" noValidate onSubmit={save}>
    <div className="bf-tabs" role="group" aria-label="Entry form sections">{[['entry', 'Entry details'], ['payment', 'Payment details'], ['files', `Attachments (${draft.attachments.length})`]].map(([key, label]) => <button type="button" key={key!} aria-pressed={tab === key} onClick={() => { setTab(key!); setError('') }}>{label}</button>)}</div>
    <div className="bf-form-content">
      <section data-section="entry" hidden={tab !== 'entry'}><div className="bf-grid">
        <label className="bf-field bf-wide">Title<input autoFocus required minLength={3} maxLength={120} value={draft.title} onChange={event => update('title', event.target.value)} placeholder={income ? 'e.g. Recyclable packaging sale' : 'e.g. Branch electricity bill'} /></label>
        <label className="bf-field">Branch<select required value={draft.branchId} onChange={event => { const branchId = event.target.value, person = context.staff.find(person => person.active && person.branchId === branchId); setDraft(old => ({ ...old, branchId, staffId: person?.id ?? '', staffName: person?.name ?? '' })); setError('') }}><option value="">Choose branch</option>{context.branches.filter(branch => branch.active || branch.id === initial.branchId).map(branch => <option key={branch.id} value={branch.id} disabled={!branch.active}>{branch.name}</option>)}</select></label>
        <label className="bf-field">Submitting staff<select required value={draft.staffId} onChange={event => update('staffId', event.target.value)}><option value="">Choose staff</option>{staff.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
        <label className="bf-field">Entry date<input required type="date" max={dayKey()} value={draft.date} onChange={event => update('date', event.target.value)} /></label>
        <label className="bf-field">Category<select required value={draft.category} onChange={event => update('category', event.target.value)}>{(income ? incomeCategories : expenseCategories).map(category => <option key={category}>{category}</option>)}</select></label>
        <label className="bf-field">Amount · INR<input required type="number" min="0.01" max={1000000} step="0.01" value={draft.amount || ''} onChange={event => { const amount = Number(event.target.value); setDraft(old => ({ ...old, amount, amountPaid: old.paymentState === 'Paid' ? amount : old.amountPaid })) }} /></label>
        <label className="bf-field">{income ? 'Receipt' : 'Bill / invoice'} number<input maxLength={100} value={draft.documentNumber} onChange={event => update('documentNumber', event.target.value)} /></label>
        <label className="bf-field bf-wide">{income ? 'Received from' : 'Vendor / payee'}<input required minLength={2} maxLength={120} value={draft.counterparty} onChange={event => update('counterparty', event.target.value)} /></label>
        <label className="bf-field">Contact mobile · optional<input type="tel" maxLength={16} value={draft.phone} onChange={event => update('phone', event.target.value)} /></label>
        <label className="bf-field">Email · optional<input type="email" maxLength={100} value={draft.email} onChange={event => update('email', event.target.value)} /></label>
        <label className="bf-field bf-wide">Notes<textarea rows={3} maxLength={1000} value={draft.notes} onChange={event => update('notes', event.target.value)} /></label>
      </div>{income && <p className="bf-note">Non-order income only. Customer order collections are already recorded in Payments.</p>}</section>
      <section data-section="payment" hidden={tab !== 'payment'}><div className="bf-grid">
        <label className="bf-field">{income ? 'Receipt' : 'Payment'} status<select value={draft.paymentState} onChange={event => { const paymentState = event.target.value as FinanceEntry['paymentState']; setDraft(old => ({ ...old, paymentState, amountPaid: paymentState === 'Unpaid' ? 0 : paymentState === 'Paid' ? old.amount : 0, reference: paymentState === 'Unpaid' ? '' : old.reference, paymentDate: paymentState === 'Unpaid' ? '' : old.paymentDate || dayKey() })) }}>{(['Unpaid', 'Partially paid', 'Paid'] as const).map(state => <option key={state} value={state}>{paymentLabel(draft.kind, state)}</option>)}</select></label>
        <label className="bf-field">Payment method<select value={draft.paymentMode} onChange={event => update('paymentMode', event.target.value as FinanceEntry['paymentMode'])}>{paymentModes.map(mode => <option key={mode}>{mode}</option>)}</select></label>
        <label className="bf-field">Amount {income ? 'received' : 'paid'} · INR<input required={draft.paymentState !== 'Unpaid'} type="number" min={draft.paymentState === 'Unpaid' ? 0 : '0.01'} max={draft.amount} step="0.01" disabled={draft.paymentState !== 'Partially paid'} value={draft.amountPaid} onChange={event => update('amountPaid', Number(event.target.value))} /></label>
        <label className="bf-field">Payment date<input required={draft.paymentState !== 'Unpaid'} disabled={draft.paymentState === 'Unpaid'} type="date" min={draft.date} max={dayKey()} value={draft.paymentDate} onChange={event => update('paymentDate', event.target.value)} /></label>
        <label className="bf-field bf-wide">{draft.paymentMode === 'Cash' ? 'Cash receipt / voucher reference' : draft.paymentMode === 'UPI' ? 'UPI transaction reference' : draft.paymentMode === 'Cheque' ? 'Cheque number / reference' : 'Transaction / payment reference'}<input required={draft.paymentState !== 'Unpaid'} minLength={draft.paymentState === 'Unpaid' ? 0 : 3} disabled={draft.paymentState === 'Unpaid'} maxLength={100} value={draft.reference} onChange={event => update('reference', event.target.value)} /></label>
        {['Bank transfer', 'Cheque', 'Card'].includes(draft.paymentMode) && <><label className="bf-field">Bank / provider · optional<input maxLength={80} value={draft.bankName} onChange={event => update('bankName', event.target.value)} /></label><label className="bf-field">Account / card last 4 · optional<input inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={draft.accountLast4} onChange={event => update('accountLast4', event.target.value)} /></label></>}
      </div><div className="bf-payment-summary"><span>Remaining {income ? 'receivable' : 'payable'}</span><strong>{money(Math.max(0, draft.amount - draft.amountPaid))}</strong></div><p className="bf-note">Payment details report an existing transaction. Saving or approval does not move money.</p></section>
      <section data-section="files" hidden={tab !== 'files'}><label className="bf-upload"><Icon name="plus" size={22} /><strong>{busy ? 'Reading attachments…' : 'Attach bills or payment proof'}</strong><span>JPEG, PNG, WebP or PDF · 2 MB per file · 3 MB total · up to 4 files</span><input ref={fileInput} type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" disabled={busy} onChange={event => void addFiles(event.target.files)} /></label><AttachmentList files={draft.attachments} onPreview={setPreview} onRemove={busy ? undefined : id => update('attachments', draft.attachments.filter(file => file.id !== id))} />{!draft.attachments.length && <p className="bf-note">No attachments added. Bills and receipts can be previewed before submission.</p>}</section>
    </div>
    {error && <p className="bf-error" role="alert">{error}</p>}
    <footer className="bf-footer"><div><small>{income ? 'Income' : 'Expense'} amount</small><strong>{money(draft.amount)}</strong></div><button type="button" className="bf-button bf-quiet" disabled={busy} onClick={onClose}>Cancel</button><button type="submit" data-action="draft" className="bf-button bf-secondary" disabled={busy}>Save draft</button><button type="submit" data-action="submit" className="bf-button" disabled={busy}>{branchRequest ? 'Submit for review' : 'Save entry'}</button></footer>
  </form></Dialog>{preview && <AttachmentPreview file={preview} crm={crm} onClose={() => setPreview(null)} />}</>
}
