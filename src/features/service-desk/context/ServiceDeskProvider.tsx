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
    if (customer) records.push({ id: 'PRV-101', queue: 'privacy', branchId: customer.branchId, personId: customer.id, person: customer.name, orderId: '', subject: 'Account deletion request', detail: 'Sample OTP-acknowledged account deletion request. Record an administrative acknowledgement only.', status: 'Requested', amount: 0, facts: [['Verification', 'Synthetic OTP proof · not live authentication'], ['Effect', 'No account or record is deleted']], history: [] })
    management.state.records.staff.slice(0, 3).forEach((person, index) => {
      const common = { branchId: text(person, 'branchId'), personId: person.id, person: text(person, 'name'), orderId: '', history: [] }
      records.push({ ...common, id: `KYC-${101 + index}`, queue: 'kyc', subject: ['Masked Aadhaar', 'Address proof', 'Driving licence'][index]!, detail: 'Synthetic document submission for review. No real identity documents are stored in this preview.', status: 'Pending', amount: 0, facts: [['Document reference', `DEMO-DOC-${101 + index}`], ['Preview', 'SAMPLE • NOT A VALID IDENTITY DOCUMENT'], ['Additional supported types', 'PAN and electricity bill']] })
      records.push({ ...common, id: `ADV-${101 + index}`, queue: 'advances', subject: 'Salary advance request', detail: ['Family medical expenses.', 'Urgent home repairs.', 'Education expenses.'][index]!, status: 'Pending', amount: [5000, 8000, 3000][index]!, facts: [['Requested amount', money([5000, 8000, 3000][index]!)], ['Requested repayment', '2 months'], ['Monthly instalment preview', money([2500, 4000, 1500][index]!)], ['Financial effect', 'Approval only · no expense, payout or payroll deduction']] })
    })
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
    const terminal = ['Resolved', 'Responded', 'Earned', 'Rejected', 'Acknowledged', 'Declined', 'Approved']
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
  function addIssue(orderId: string, category: string, detail: string) {
    const order = admin.state.orders.find(row => row.id === orderId)
    if (!order || !['Pickup / drop-off', 'Delay / tracking', 'Item care / missing item', 'Invoice / payment', 'Other'].includes(category)) return 'Choose an order and issue category.'
    if (detail.trim().length < 10 || detail.trim().length > 1000) return 'Describe the issue in 10–1,000 characters.'
    const record: DeskRecord = { id: makeId('ISS'), queue: 'support', branchId: order.branchId, personId: order.customerId, person: order.snapshot.customer, orderId, subject: category, detail: detail.trim(), status: 'Open', amount: 0, facts: [['Source', 'Admin-created demo issue']], history: [] }
    publish(record, null, 'Order issue created'); return null
  }
  return <ServiceDeskContext.Provider value={{ records, decide, addIssue }}>{children}</ServiceDeskContext.Provider>
}
