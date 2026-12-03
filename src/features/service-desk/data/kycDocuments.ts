import type { DeliveryAgent } from '@/types/admin'
import type { DeskRecord, KycDocument, KycDocumentKind, KycStatus } from '../types'
import { dayKey, shiftDay } from '@/utils/date'

export const requiredKycDocuments: KycDocumentKind[] = ['Aadhaar', 'PAN', 'Driving License', 'Address proof', 'Electricity / Light Bill']
export function kycPacketStatus(documents: KycDocument[]): KycStatus {
  if (documents.some(document => document.status === 'Rejected')) return 'Rejected'
  return requiredKycDocuments.every(kind => documents.some(document => document.kind === kind && document.status === 'Approved')) ? 'Approved' : 'Pending'
}
const xmlEntities: Record<string, string> = { '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }
const escapeXml = (value: string) => value.replace(/[<>&"']/g, character => xmlEntities[character] ?? character)

/** Clearly marked synthetic file previews, never government-issued document replicas. */
export function samplePreview(kind: KycDocumentKind, name: string, reference: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="620" viewBox="0 0 960 620"><rect width="960" height="620" fill="#f4f8fb"/><rect x="45" y="40" width="870" height="540" rx="20" fill="white" stroke="#d5e3eb" stroke-width="2"/><rect x="45" y="40" width="870" height="90" rx="20" fill="#eaf5fb"/><path d="M45 100h870v30H45z" fill="#eaf5fb"/><g font-family="Arial,sans-serif"><text x="85" y="92" font-size="19" font-weight="700" fill="#40748d">RIDER UPLOAD · SYNTHETIC SAMPLE</text><text x="85" y="195" font-size="35" font-weight="700" fill="#173e53">${escapeXml(kind)}</text><text x="85" y="237" font-size="17" fill="#698393">Document preview for verification workflow</text><rect x="85" y="280" width="130" height="145" rx="12" fill="#eef4f7"/><circle cx="150" cy="325" r="24" fill="#b9ceda"/><path d="M110 399c0-50 80-50 80 0" fill="#b9ceda"/><text x="250" y="306" font-size="15" fill="#698393">UPLOADED BY RIDER</text><text x="250" y="340" font-size="25" font-weight="700" fill="#274e64">${escapeXml(name)}</text><text x="250" y="385" font-size="16" fill="#698393">MASKED SAMPLE REFERENCE</text><text x="250" y="416" font-size="24" fill="#274e64">${escapeXml(reference)}</text><path d="M85 458h790" stroke="#e0e9ef"/><text x="85" y="500" font-size="17" font-weight="700" fill="#b13f64">SAMPLE — NOT A VALID IDENTITY DOCUMENT</text><text x="85" y="534" font-size="15" fill="#698393">No real identity numbers, address, signatures or government logos.</text></g></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
export function createRiderKycRecords(riders: DeliveryAgent[]): DeskRecord[] {
  const today = dayKey()
  return riders.map((rider, index): DeskRecord => {
    const uploadedAt = `${shiftDay(today, -(index % 5))}T09:30:00+05:30`
    const status: KycStatus = index % 3 === 1 ? 'Approved' : index % 3 === 2 ? 'Rejected' : 'Pending'
    const documents: KycDocument[] = requiredKycDocuments.map((kind, position): KycDocument => {
      const reference = [`XXXX XXXX ${3800 + index}`, `••••••${40 + index}K`, `DL •••• ${6700 + index}`, `ADDRESS •••• ${9100 + index}`, `UTILITY •••• ${7200 + index}`][position]!
      const documentStatus: KycStatus = status === 'Approved' ? 'Approved' : status === 'Rejected' && kind === 'Address proof' ? 'Rejected' : 'Pending'
      const rejectionReason = documentStatus === 'Rejected' ? 'Address is not readable. Please upload a clear, complete address proof.' : ''
      const id = `KYC-DOC-${rider.id}-${position + 1}`
      return { id, kind, version: 1, previousVersions: [], fileName: `${rider.id.toLowerCase()}-${kind.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.svg`, mimeType: 'image/svg+xml', uploadedAt, uploadedBy: rider.name, maskedReference: reference, previewUrl: samplePreview(kind, rider.name, reference), status: documentStatus, rejectionReason, history: [
        { at: uploadedAt, actor: rider.name, status: 'Pending', note: 'Document uploaded by rider.' },
        ...(documentStatus !== 'Pending' ? [{ at: `${shiftDay(today, -(index % 5))}T11:00:00+05:30`, actor: 'Branch verification team', status: documentStatus, note: rejectionReason || 'Document reviewed and approved.' }] : []),
      ] }
    })
    return { id: `KYC-${101 + index}`, queue: 'kyc', branchId: rider.branchId, personId: rider.id, person: rider.name, orderId: '', subject: 'Rider KYC verification', detail: 'Rider-uploaded Aadhaar, PAN, Driving License, address proof and electricity bill. Static sample documents.', status: kycPacketStatus(documents), amount: 0, facts: [['Uploaded by', rider.name], ['Documents', '5 files'], ['Contact', rider.phone]], documents, history: [
      { at: uploadedAt, actor: rider.name, status: 'Pending', note: 'Submitted five documents for KYC review.' },
      ...documents.flatMap(document => document.history.filter(event => event.status !== 'Pending').map(event => ({ ...event, note: `${document.kind}: ${event.note}` }))),
    ] }
  })
}
