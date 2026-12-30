import type { KycDocument, KycDocumentKind, KycStatus } from '../types'

export const requiredKycDocuments: KycDocumentKind[] = ['Aadhaar', 'PAN', 'Driving License', 'Address proof', 'Electricity / Light Bill']

export function kycPacketStatus(documents: KycDocument[]): KycStatus {
  if (documents.some(document => document.status === 'Rejected')) return 'Rejected'
  return requiredKycDocuments.every(kind => documents.some(document => document.kind === kind && document.status === 'Approved')) ? 'Approved' : 'Pending'
}
