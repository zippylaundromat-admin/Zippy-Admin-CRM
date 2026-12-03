import { createRiderKycRecords, kycPacketStatus, requiredKycDocuments, samplePreview } from '../data/kycDocuments'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useManagement } from '@/features/management/context/ManagementContext'
import { text } from '@/features/management/types'
import { makeId, money } from '@/utils/date'
import { queues, type DeskRecord } from '../types'
import { ServiceDeskContext } from './ServiceDeskContext'
export function ServiceDeskProvider({ children }: { children: ReactNode }) {
  const admin = useAdmin(), management = useManagement()
  function seed(): DeskRecord[] {
    const orders = admin.state.orders.filter(order => order.status === 'Delivered').slice(0, 3)
    const records: DeskRecord[] = []
    orders.forEach((order, index) => {
      const common = { branchId: order.branchId, personId: order.customerId, person: order.snapshot.customer, orderId: order.id, amount: 0, history: [] }
      records.push({ ...common, id: `ISS-${101 + index}`, queue: 'support', subject: ['Delay / tracking', 'Item care / missing item', 'Invoice / payment'][index]!, detail: ['Please confirm the delivery time for my order.', 'Please check the care label on the blue shirt.', 'Please explain the invoice and payment breakdown.'][index]!, status: 'Open', facts: [['Source', 'Synthetic customer-app issue']] })
      records.push({ ...common, id: `REV-${101 + index}`, queue: 'reviews', subject: 'Order service review', detail: ['Beautifully packed and delivered on time.', 'Cleaning was good; delivery updates could be clearer.', 'Friendly service and careful garment handling.'][index]!, status: 'Unread', facts: [['Service rating', `${[5, 4, 5][index]} / 5`], ['Delivery rating', order.mode === 'Branch drop-off' ? 'Not applicable · branch drop-off' : `${[5, 3, 4][index]} / 5`], ['Overall rating', `${[5, 4, 5][index]} / 5`]] })
    })
    admin.state.customers.slice(0, 3).forEach((person, index) => records.push({ id: `REF-${101 + index}`, queue: 'referrals', branchId: person.branchId, personId: person.id, person: person.name, orderId: '', subject: `Referral ZIPPY${101 + index}`, detail: 'A sample qualifying referral is awaiting an administrator decision.', status: 'Pending', amount: 100, facts: [['Reward', money(100)], ['Eligibility', 'Demo qualifying order confirmed'], ['Wallet credit', 'Once only on approval']], history: [] }))
    const customer = admin.state.customers[0]
    if (customer) records.push({ id: 'PRV-101', queue: 'privacy', branchId: customer.branchId, personId: customer.id, person: customer.name, orderId: '', subject: 'Account deletion request', detail: 'Static account deletion request. Track acknowledgement, processing and administrative completion.', status: 'Requested', amount: 0, facts: [['Verification', 'Synthetic OTP proof · not live authentication'], ['Effect', 'No account or record is deleted']], history: [] })
    management.state.records.staff.slice(0, 3).forEach((person, index) => {
      const common = { branchId: text(person, 'branchId'), personId: person.id, person: text(person, 'name'), orderId: '', history: [] }
      records.push({ ...common, id: `ADV-${101 + index}`, queue: 'advances', subject: 'Salary advance request', detail: ['Family medical expenses.', 'Urgent home repairs.', 'Education expenses.'][index]!, status: 'Pending', amount: [5000, 8000, 3000][index]!, facts: [['Requested amount', money([5000, 8000, 3000][index]!)], ['Requested repayment', '2 months'], ['Monthly instalment preview', money([2500, 4000, 1500][index]!)], ['Financial effect', 'Approval only · no expense, payout or payroll deduction']] })
    })
    records.push(...createRiderKycRecords(admin.state.agents))
    return records
  }
  const [records, update] = useState(seed), ref = useRef(records)
  useEffect(() => {
    const reset = () => { const next = seed(); ref.current = next; update(next) }
    window.addEventListener('zippy:management-reset', reset)
    return () => window.removeEventListener('zippy:management-reset', reset)
    // Reset uses the mounted demo seed; records are otherwise retained across routes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  function publish(record: DeskRecord, before: DeskRecord | null, action: string) {
    const next = before ? ref.current.map(row => row.id === record.id ? record : row) : [record, ...ref.current]
    ref.current = next; update(next)
    window.dispatchEvent(new CustomEvent('zippy:admin-audit', { detail: { id: makeId('AU'), at: new Date().toISOString(), actor: admin.state.profileName, module: 'Service desk', action, entityId: record.id, branchId: record.branchId, before: JSON.stringify(before, null, 2), after: JSON.stringify(record, null, 2) } }))
    admin.notify(`${action}. Demo record only.`)
  }
  function decide(id: string, status: string, note: string, owner: string) {
    const record = ref.current.find(row => row.id === id)
    if (!record) return 'This request is no longer available.'
    if (!(queues[record.queue].states as readonly string[]).includes(status)) return 'Choose a valid status.'
    if (note.trim().length < 5 || note.trim().length > 1000) return 'Enter a note of 5–1,000 characters.'
    const terminal = ['Resolved', 'Responded', 'Earned', 'Rejected', 'Completed', 'Declined', 'Approved']
    if (record.queue === 'kyc') {
      if (status === 'Rejected') return 'Reject the relevant document in KYC Verification and provide its rejection reason.'
      if (status === 'Approved' && !requiredKycDocuments.every(kind => record.documents?.some(document => document.kind === kind && document.status === 'Approved'))) return 'Review and approve each required document before approving KYC.'
    }
    if (record.queue === 'privacy') {
      const allowed: Record<string, string[]> = { Requested: ['Acknowledged', 'Declined'], Acknowledged: ['Processing', 'Declined'], Processing: ['Completed', 'Declined'] }
      if (!allowed[record.status]?.includes(status)) return 'Privacy requests must be acknowledged, processed, then completed in order.'
    }
    if (terminal.includes(record.status)) return 'This decision has already been recorded.'
    if (record.queue === 'support' && status === 'Open') return 'Choose In progress or Resolved.'
    if (record.queue !== 'support' && status === queues[record.queue].states[0]) return 'Choose a review decision.'
    const staff = management.state.records.staff.find(row => row.id === owner && text(row, 'branchId') === record.branchId && text(row, 'status') === 'Active')
    if (record.queue === 'support' && !staff) return 'Choose an active owner from the request’s branch.'
    if (record.queue === 'referrals' && status === 'Earned') {
      const result = admin.operate({ type: 'adjustWallet', id: `REWARD-${record.id}`, customerId: record.personId, branchId: record.branchId, amount: record.amount, reason: `Approved referral reward ${record.id}: ${note.trim()}` })
      if (result.error) return result.error
    }
    publish({ ...record, status, facts: record.queue === 'support' ? [...record.facts.filter(([key]) => key !== 'Assigned owner'), ['Assigned owner', text(staff!, 'name')]] : record.facts, history: [...record.history, { at: new Date().toISOString(), actor: admin.state.profileName, status, note: note.trim() }] }, record, `${queues[record.queue].title}: ${status}`)
    return null
  }
  function reviewKycDocument(recordId: string, documentId: string, status: 'Approved' | 'Rejected', reason: string) {
    const record = ref.current.find(row => row.id === recordId && row.queue === 'kyc' && (admin.branchId === 'all' || row.branchId === admin.branchId))
    const document = record?.documents?.find(row => row.id === documentId)
    if (!record || !document) return 'This document is not available in the selected branch.'
    if (status !== 'Approved' && status !== 'Rejected') return 'Choose Approve or Reject.'
    if (document.status !== 'Pending') return 'This document already has a verification decision.'
    if (status === 'Rejected' && (reason.trim().length < 5 || reason.trim().length > 1000)) return 'Enter a rejection reason of 5–1,000 characters.'
    if (!document.previewUrl) return 'This document has no preview. Request a complete submission before approval.'
    const note = status === 'Rejected' ? reason.trim() : reason.trim() || 'Document reviewed and approved.'
    const event = { at: new Date().toISOString(), actor: admin.state.profileName, status, note }
    const documents = record.documents!.map(row => row.id === documentId ? { ...row, status, rejectionReason: status === 'Rejected' ? note : '', history: [...row.history, event] } : row)
    publish({ ...record, documents, status: kycPacketStatus(documents), history: [...record.history, { ...event, note: `${document.kind}: ${note}` }] }, record, `${document.kind}: ${status}`)
    return null
  }
  function replaceKycDocument(recordId: string, documentId: string) {
    const record = ref.current.find(row => row.id === recordId && row.queue === 'kyc' && (admin.branchId === 'all' || row.branchId === admin.branchId))
    const document = record?.documents?.find(row => row.id === documentId)
    if (!record || !document || document.status !== 'Rejected') return 'Only rejected documents can receive a sample resubmission.'
    const { previousVersions, ...previous } = document
    const version = (document.version ?? 1) + 1, at = new Date().toISOString()
    const event = { at, actor: record.person, status: 'Pending' as const, note: `${document.kind}: sample replacement version ${version} received.` }
    const replacement = { ...document, version, previousVersions: [...(previousVersions ?? []), previous], uploadedAt: at, fileName: `${record.personId}-${document.kind.replace(/[^a-z0-9]/gi, '-')}-v${version}.svg`, previewUrl: samplePreview(document.kind, record.person, `${document.maskedReference} · VERSION ${version}`), status: 'Pending' as const, rejectionReason: '', history: [event] }
    const documents = record.documents!.map(row => row.id === documentId ? replacement : row)
    publish({ ...record, documents, status: kycPacketStatus(documents), history: [...record.history, event] }, record, 'Sample KYC resubmission received')
    return null
  }
  function reply(id: string, body: string, channel: string) {
    const record = ref.current.find(row => row.id === id && ['support', 'reviews'].includes(row.queue))
    if (!record || body.trim().length < 5 || body.trim().length > 1000 || !['In-app', 'Email', 'SMS', 'WhatsApp'].includes(channel)) return 'Choose a channel and enter 5–1,000 characters.'
    if ((record.messages ?? []).some(message => message.status === 'Queued')) return 'Complete delivery of the queued response first.'
    const at = new Date().toISOString()
    const message = { id: makeId('MSG'), body: body.trim(), channel, status: 'Queued' as const, at, actor: admin.state.profileName }
    publish({ ...record, messages: [...(record.messages ?? []), message], history: [...record.history, { at, actor: admin.state.profileName, status: record.status, note: `Customer response queued via ${channel}.` }] }, record, 'Customer response queued')
    return null
  }
  function deliverReply(id: string, messageId: string, status: 'Delivered' | 'Failed') {
    const record = ref.current.find(row => row.id === id)
    const message = record?.messages?.find(row => row.id === messageId)
    if (!record || !message || message.status === 'Delivered') return 'This response is already delivered or unavailable.'
    publish({ ...record, messages: record.messages!.map(row => row.id === messageId ? { ...row, status } : row), history: [...record.history, { at: new Date().toISOString(), actor: admin.state.profileName, status: record.status, note: `Static ${message.channel} delivery: ${status.toLowerCase()}.` }] }, record, `Response ${status.toLowerCase()}`)
    return null
  }
  function advanceAction(id: string, action: 'disburse' | 'repay', amount: number, reference: string, months: number) {
    const record = ref.current.find(row => row.id === id && row.queue === 'advances')
    if (!record || reference.trim().length < 3 || reference.trim().length > 100) return 'Enter a payout or repayment reference of 3–100 characters.'
    if (action === 'disburse') {
      if (record.status !== 'Approved' || record.advance) return 'Approve this request before recording its first disbursement.'
      if (!Number.isInteger(months) || months < 1 || months > 12) return 'Choose a repayment period of 1–12 months.'
      publish({ ...record, advance: { reference: reference.trim(), at: new Date().toISOString(), months, payments: [] }, history: [...record.history, { at: new Date().toISOString(), actor: admin.state.profileName, status: 'Disbursed', note: `${money(record.amount)} · ${reference.trim()} · ${months} instalments. Static record only.` }] }, record, 'Advance disbursement recorded')
    } else {
      if (!record.advance) return 'Record disbursement before repayments.'
      const paid = record.advance.payments.reduce((sum, row) => sum + Math.round(row.amount * 100), 0), remaining = Math.round(record.amount * 100) - paid
      if (!Number.isFinite(amount) || Math.round(amount * 100) <= 0 || Math.round(amount * 100) > remaining) return 'Repayment must be within the outstanding balance.'
      if (record.advance.payments.some(row => row.reference.toLowerCase() === reference.trim().toLowerCase())) return 'This repayment reference is already recorded.'
      const payment = { amount: Math.round(amount * 100) / 100, reference: reference.trim(), at: new Date().toISOString() }
      publish({ ...record, advance: { ...record.advance, payments: [...record.advance.payments, payment] }, history: [...record.history, { at: payment.at, actor: admin.state.profileName, status: remaining === Math.round(amount * 100) ? 'Repaid' : 'Repayment', note: `${money(payment.amount)} · ${payment.reference}` }] }, record, 'Advance repayment recorded')
    }
    return null
  }
  function addIssue(orderId: string, category: string, detail: string) {
    const order = admin.state.orders.find(row => row.id === orderId)
    if (!order || !['Pickup / drop-off', 'Delay / tracking', 'Item care / missing item', 'Invoice / payment', 'Other'].includes(category)) return 'Choose an order and issue category.'
    if (detail.trim().length < 10 || detail.trim().length > 1000) return 'Describe the issue in 10–1,000 characters.'
    const record: DeskRecord = { id: makeId('ISS'), queue: 'support', branchId: order.branchId, personId: order.customerId, person: order.snapshot.customer, orderId, subject: category, detail: detail.trim(), status: 'Open', amount: 0, facts: [['Source', 'Admin-created demo issue']], history: [] }
    publish(record, null, 'Order issue created'); return null
  }
  return <ServiceDeskContext.Provider value={{ records, decide, reviewKycDocument, replaceKycDocument, reply, deliverReply, advanceAction, addIssue }}>{children}</ServiceDeskContext.Provider>
}
