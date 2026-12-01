export const queues = {
  support: { title: 'Order support', description: 'Order issues, branch ownership and internal resolution notes.', states: ['Open', 'In progress', 'Resolved'] },
  reviews: { title: 'Customer reviews', description: 'Service, delivery and overall feedback with demo response notes.', states: ['Unread', 'Responded'] },
  referrals: { title: 'Referral rewards', description: 'Review eligibility and credit approved demo rewards to the customer wallet.', states: ['Pending', 'Earned', 'Rejected'] },
  privacy: { title: 'Privacy requests', description: 'Acknowledge account deletion requests without deleting any customer data.', states: ['Requested', 'Acknowledged', 'Declined'] },
  kyc: { title: 'Staff KYC', description: 'Review synthetic document submissions and record verification decisions.', states: ['Pending', 'Approved', 'Rejected'] },
  advances: { title: 'Salary advances', description: 'Review requested amounts, repayment plans and reasons. Approval does not disburse money or change payroll.', states: ['Pending', 'Approved', 'Rejected'] },
} as const
export type Queue = keyof typeof queues
export interface DeskRecord {
  id: string
  queue: Queue
  branchId: string
  personId: string
  person: string
  orderId: string
  subject: string
  detail: string
  status: string
  amount: number
  facts: [string, string][]
  history: { at: string; actor: string; status: string; note: string }[]
}
