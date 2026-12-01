import { useState } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useManagement } from '@/features/management/context/ManagementContext'
import { text, number, type RecordRow } from '@/features/management/types'
import { offersDefinition } from '@/features/offers/data/definition'
import { offerStatus } from '@/features/management/rules'
import { displayDate, makeId, money } from '@/utils/date'
import { useCrm } from '../../context/CrmContext'
import { useCrmAccess } from '../../access/CrmAccessContext'
import { CrmBadge, CrmPanel, CrmTable } from '../../components/CrmPrimitives'
import { CrmEntityForm } from '../../operations/components/CrmEntityForm'
import { CrmWorkflowDialog } from '../../operations/components/CrmWorkflowDialog'
import { matchesSearch, inPeriod } from '../../utils/filters'
export function CrmOffersPage() {
  const admin = useAdmin(), management = useManagement(), crm = useCrm(), access = useCrmAccess(), [status, setStatus] = useState('all'), [view, setView] = useState<'offers' | 'usage'>('offers'), [edit, setEdit] = useState<RecordRow | null | undefined>(undefined), [offer, setOffer] = useState<RecordRow | null>(null), [requestId, setRequestId] = useState('')
  const rows = management.state.records.offers.filter(row => (admin.branchId === 'all' || text(row, 'branchId') === 'all' || text(row, 'branchId') === admin.branchId) && (status === 'all' || offerStatus(row) === status) && matchesSearch(crm.search, row.id, text(row, 'name'), text(row, 'code')))
  const usages = management.state.redemptions.filter(row => (admin.branchId === 'all' || row.branchId === admin.branchId) && inPeriod(row.at, crm.from, crm.date) && management.state.records.offers.some(offer => offer.id === row.offerId && matchesSearch(crm.search, text(offer, 'name'), text(offer, 'code'))))
  return <><div className="crm-queue-tools"><div className="crm-tabs" role="group" aria-label="Offers workspace"><button type="button" aria-pressed={view === 'offers'} onClick={() => setView('offers')}>Offers · {rows.length}</button><button type="button" aria-pressed={view === 'usage'} onClick={() => setView('usage')}>Simulated usage · {usages.length}</button></div></div>
    {view === 'offers' ? <CrmPanel title="Branch offers" subtitle="Current eligibility uses today. Global offers are visible; branch-owned offers can be edited." action={access.can('offers', 'manage') && <button type="button" className="crm-button" onClick={() => setEdit(null)}>+ Branch offer</button>}>
      <div className="crm-queue-tools"><label className="crm-sort">Status <select value={status} onChange={event => setStatus(event.target.value)}>{['all', 'Active', 'Scheduled', 'Expired', 'Exhausted', 'Inactive'].map(value => <option key={value}>{value}</option>)}</select></label></div>
      <CrmTable<RecordRow> rows={rows} label="CRM branch offers" columns={[
        { key: 'offer', label: 'Offer', render: row => <span className="crm-cell-stack"><strong>{text(row, 'name')}</strong><small>{text(row, 'code')}</small></span> },
        { key: 'benefit', label: 'Benefit', render: row => <span className="crm-cell-stack"><strong>{text(row, 'kind') === 'Percentage' ? `${number(row, 'value')}%` : money(number(row, 'value'))} off</strong><small>Capped at {money(number(row, 'cap'))}</small></span> },
        { key: 'date', label: 'Validity', render: row => `${displayDate(text(row, 'starts'), true)} – ${displayDate(text(row, 'ends'), true)}` },
        { key: 'status', label: 'Status', render: row => <CrmBadge status={offerStatus(row)} /> },
        { key: 'branch', label: 'Branch', render: row => text(row, 'branchId') === 'all' ? 'All assigned branches' : admin.state.branches.find(branch => branch.id === text(row, 'branchId'))?.name },
        { key: 'minimum', label: 'Minimum subtotal', render: row => money(number(row, 'minimum')) },
        { key: 'usage', label: 'Usage', render: row => `${number(row, 'used')} / ${number(row, 'limit')} uses` },
        { key: 'actions', label: 'Actions', render: row => <div className="crm-operation-actions">{access.can('offers', 'manage') && <button type="button" onClick={() => { setOffer(row); setRequestId(makeId('CRM-USE')) }}>Simulate eligible use</button>}{access.can('offers', 'manage') && text(row, 'branchId') !== 'all' && <button type="button" onClick={() => setEdit(row)}>Edit offer</button>}</div> },
      ]} />
    </CrmPanel> : <CrmPanel title="Simulated usage" subtitle="Updates offer usage counts only; existing order and invoice discounts stay independent."><CrmTable rows={usages} label="CRM offer usage" columns={[
      { key: 'date', label: 'Date', render: row => displayDate(row.at) },
      { key: 'offer', label: 'Offer', render: row => text(management.state.records.offers.find(offer => offer.id === row.offerId)!, 'code') },
      { key: 'base', label: 'Subtotal', render: row => money(row.subtotal) },
      { key: 'discount', label: 'Discount', render: row => money(row.discount) },
    ]} /></CrmPanel>}
{edit !== undefined && <CrmEntityForm definition={offersDefinition} initial={edit} onClose={() => setEdit(undefined)} />}{offer && <CrmWorkflowDialog key={requestId} title="Simulate branch offer usage" description={`${text(offer, 'code')}. Dates, branch, minimum subtotal, cap and usage limit are validated. Successful simulations consume one demo use; no order price changes.`} fields={[{ key: 'branch', label: 'Branch', type: 'select', options: admin.state.branches.filter(branch => text(offer, 'branchId') === 'all' || branch.id === text(offer, 'branchId')).map(branch => ({ value: branch.id, label: branch.name })) }, { key: 'subtotal', label: 'Order subtotal (INR)', type: 'number', value: String(number(offer, 'minimum')), min: 0.01, max: 1000000, step: 0.01 }]} onClose={() => setOffer(null)} onSubmit={values => management.useOffer(requestId, offer.id, values['branch']!, Number(values['subtotal'])).error} />}</>
}
