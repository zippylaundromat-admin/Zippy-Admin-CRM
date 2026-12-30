import { getSupabaseClient } from '@/lib/supabase/client'
import type { DeskRecord, KycDocument, KycDocumentKind, KycStatus } from '../types'
import { kycPacketStatus, requiredKycDocuments } from './kycDocuments'

type StaffDocumentRow = {
  id: string
  staff_id: string
  branch_id: string
  document_type: string
  version: number
  storage_path: string
  original_filename: string
  mime_type: string
  size_bytes: number
  status: 'pending' | 'approved' | 'rejected' | 'superseded' | 'deleted'
  created_at: string
  reviewed_by: string | null
  reviewed_at: string | null
  rejection_reason: string | null
  review_note: string | null
  supersedes_document_id: string | null
}

type ProfileRow = { id: string; full_name: string; phone_e164: string | null; email: string | null }

const kinds: Record<string, KycDocumentKind> = {
  masked_aadhaar: 'Aadhaar',
  pan: 'PAN',
  driving_licence: 'Driving License',
  address_proof: 'Address proof',
  electricity_bill: 'Electricity / Light Bill',
}
const statuses: Record<StaffDocumentRow['status'], KycStatus> = {
  pending: 'Pending', approved: 'Approved', rejected: 'Rejected', superseded: 'Rejected', deleted: 'Rejected',
}

async function signedPreview(path: string) {
  const { data, error } = await getSupabaseClient().storage.from('staff-documents').createSignedUrl(path, 3600)
  return error ? '' : data.signedUrl
}

export async function readRiderKycRecords(branchId: string): Promise<DeskRecord[]> {
  const client = getSupabaseClient()
  let query = client.from('staff_documents').select('id,staff_id,branch_id,document_type,version,storage_path,original_filename,mime_type,size_bytes,status,created_at,reviewed_by,reviewed_at,rejection_reason,review_note,supersedes_document_id').neq('status', 'deleted').order('version', { ascending: false })
  if (branchId !== 'all') query = query.eq('branch_id', branchId)
  const { data, error } = await query
  if (error) throw new Error('Rider KYC submissions could not be loaded from Supabase.')
  const rows = (data ?? []) as StaffDocumentRow[]
  const staffIds = [...new Set(rows.map(row => row.staff_id))]
  if (!staffIds.length) return []
  const { data: profiles, error: profileError } = await client.rpc('admin_kyc_rider_directory', { p_branch_id: branchId === 'all' ? null : branchId })
  if (profileError) throw new Error('Rider details are not available under the current KYC access policy.')
  const people = new Map(((profiles ?? []) as ProfileRow[]).filter(profile => staffIds.includes(profile.id)).map(profile => [profile.id, profile]))
  const signed = new Map<string, string>()
  await Promise.all(rows.map(async row => { signed.set(row.id, await signedPreview(row.storage_path)) }))
  const toDocument = (row: StaffDocumentRow): KycDocument => {
    const person = people.get(row.staff_id)
    return {
      id: row.id,
      kind: kinds[row.document_type] ?? row.document_type as KycDocumentKind,
      version: row.version,
      previousVersions: [],
      fileName: row.original_filename,
      mimeType: row.mime_type,
      uploadedAt: row.created_at,
      uploadedBy: person?.full_name || 'Rider',
      maskedReference: 'Hidden for secure KYC review',
      previewUrl: signed.get(row.id) ?? '',
      status: statuses[row.status],
      rejectionReason: row.rejection_reason ?? '',
      history: [
        { at: row.created_at, actor: person?.full_name || 'Rider', status: 'Pending', note: 'Document uploaded by rider.' },
        ...(row.reviewed_at ? [{ at: row.reviewed_at, actor: 'Service Desk reviewer', status: statuses[row.status], note: row.rejection_reason || row.review_note || `Document ${row.status}.` }] : []),
      ],
    }
  }
  const grouped = new Map<string, StaffDocumentRow[]>()
  for (const row of rows) grouped.set(row.staff_id, [...(grouped.get(row.staff_id) ?? []), row])
  return Promise.all([...grouped.entries()].map(async ([staffId, staffRows]): Promise<DeskRecord> => {
    const person = people.get(staffId)
    const documents = await Promise.all(requiredKycDocuments.map(async kind => {
      const versions = staffRows.filter(row => kinds[row.document_type] === kind).sort((a, b) => b.version - a.version)
      if (!versions.length) return null
      const current = toDocument(versions[0]!)
      current.previousVersions = versions.slice(1).map(toDocument)
      return current
    }))
    const currentDocuments = documents.filter((document): document is KycDocument => document !== null)
    const first = staffRows[0]!
    const phone = person?.phone_e164 ?? 'Mobile unavailable'
    const history = staffRows.flatMap(row => toDocument(row).history.map(event => ({ ...event, note: `${kinds[row.document_type] ?? row.document_type}: ${event.note}` })))
    return {
      id: staffId, queue: 'kyc', branchId: first.branch_id, personId: staffId,
      person: person?.full_name || 'Rider', orderId: '', subject: 'Rider KYC verification',
      detail: 'Rider-uploaded identity and address documents.', status: kycPacketStatus(currentDocuments), amount: 0,
      documents: currentDocuments,
      facts: [['Mobile', phone], ['Email', person?.email || 'Not provided'], ['Documents', `${currentDocuments.length} / ${requiredKycDocuments.length} files`]],
      history: history.sort((a, b) => b.at.localeCompare(a.at)),
    }
  }))
}

export async function reviewRiderKycDocument(documentId: string, status: 'Approved' | 'Rejected', reason: string) {
  const rejection = reason.trim()
  if (status === 'Rejected' && (rejection.length < 5 || rejection.length > 1000)) return 'Enter a rejection reason of 5–1,000 characters.'
  const { data: auth } = await getSupabaseClient().auth.getUser()
  if (!auth.user) return 'Your Admin session has expired. Sign in again.'
  const { data: reviewer, error: reviewerError } = await getSupabaseClient().from('profiles').select('id').eq('auth_user_id', auth.user.id).maybeSingle()
  if (reviewerError || !reviewer?.id) return 'Your Admin profile could not be verified for KYC review.'
  const { data, error } = await getSupabaseClient().from('staff_documents').update({
    status: status.toLowerCase(), reviewed_by: reviewer.id, reviewed_at: new Date().toISOString(),
    rejection_reason: status === 'Rejected' ? rejection : null,
    review_note: status === 'Approved' ? rejection || 'Document reviewed and approved.' : null,
  }).eq('id', documentId).in('status', ['pending', 'approved']).select('id').maybeSingle()
  if (error) return error.message
  if (!data) return 'This document changed or is no longer available. Refresh KYC Verification.'
  return null
}

export function subscribeToRiderKyc(onChange: () => void) {
  const client = getSupabaseClient()
  const channel = client.channel('service-desk-rider-kyc')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'staff_documents' }, onChange)
    .subscribe()
  return () => { void client.removeChannel(channel) }
}
