export const queues = {
  support: { title: 'Order support', description: 'Order issues, branch ownership and internal resolution notes.', states: ['Open', 'In progress', 'Resolved'] },
  reviews: { title: 'Customer reviews', description: 'Review customer feedback and track customer-visible responses.', states: ['Unread', 'Responded'] },
  referrals: { title: 'Referral rewards', description: 'Review eligibility and credit approved demo rewards to the customer wallet.', states: ['Pending', 'Earned', 'Rejected'] },
  privacy: { title: 'Privacy requests', description: 'Track privacy request processing and administrative completion.', states: ['Requested', 'Acknowledged', 'Processing', 'Completed', 'Declined'] },
  kyc: { title: 'KYC Verification', description: 'Review rider-uploaded documents, verification decisions and history.', states: ['Pending', 'Approved', 'Rejected'] },
  advances: { title: 'Salary advances', description: 'Review requested amounts, repayment plans and reasons. Approval does not disburse money or change payroll.', states: ['Pending', 'Approved', 'Rejected'] },
} as const
export type Queue = keyof typeof queues
export type KycStatus = 'Pending' | 'Approved' | 'Rejected'
export type KycDocumentKind = 'Aadhaar' | 'PAN' | 'Driving License' | 'Address proof' | 'Electricity / Light Bill'
export interface KycVerificationEvent { at: string; actor: string; status: KycStatus; note: string }
export interface KycDocument { version?: number; previousVersions?: Omit<KycDocument, 'previousVersions'>[]; id: string; kind: KycDocumentKind; fileName: string; mimeType: string; uploadedAt: string; uploadedBy: string; maskedReference: string; previewUrl: string; status: KycStatus; rejectionReason: string; history: KycVerificationEvent[] }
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
  documents?: KycDocument[]
  messages?: { id: string; body: string; channel: string; status: 'Queued' | 'Delivered' | 'Failed'; at: string; actor: string }[]
  advance?: { reference: string; at: string; months: number; payments: { amount: number; reference: string; at: string }[] }
  facts: [string, string][]
  history: { at: string; actor: string; status: string; note: string }[]
}
