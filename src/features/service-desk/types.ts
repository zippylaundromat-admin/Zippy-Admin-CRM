export const queues = {
  support: { title: 'Order support', description: 'Order issues, branch ownership and internal resolution notes.', states: ['Open', 'In progress', 'Resolved'] },
  reviews: { title: 'Customer reviews', description: 'Review customer feedback and track customer-visible responses.', states: ['Unread', 'Responded'] },
  referrals: { title: 'Referral rewards', description: 'Referral records visible under the existing access policy.', states: ['Pending', 'Earned', 'Rejected'] },
  privacy: { title: 'Privacy requests', description: 'Track identity-verified review and backend processing.', states: ['Requested', 'Acknowledged', 'Approved', 'Processing', 'Completed', 'Declined', 'Failed'] },
  kyc: { title: 'KYC Verification', description: 'Review rider-uploaded documents, verification decisions and history.', states: ['Pending', 'Approved', 'Rejected'] },
  advances: { title: 'Salary advances', description: 'Rider advance requests and repayment records from Supabase.', states: ['Pending', 'Approved', 'Rejected', 'Disbursed', 'Settled'] },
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
  updatedAt?: string
  documents?: KycDocument[]
  messages?: { id: string; body: string; channel: string; status: 'Queued' | 'Delivered' | 'Failed'; at: string; actor: string }[]
  facts: [string, string][]
  history: { at: string; actor: string; status: string; note: string }[]
}
