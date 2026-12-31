import { getSupabaseClient } from '@/lib/supabase/client'
import type { AdminCustomer, AdminOrder } from '@/types/admin'
import type { DeskRecord } from '../types'

type Row = Record<string, any>
async function read(table: string, columns: string) {
  const client = getSupabaseClient()
  const result: Row[] = []
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await client.from(table).select(columns).order('created_at', { ascending: false }).range(offset, offset + 499)
    if (error) throw error
    const page = (data ?? []) as Row[]
    result.push(...page)
    if (page.length < 500) return result
  }
}
export async function readServiceDeskRecords(orders: AdminOrder[], customers: AdminCustomer[]): Promise<DeskRecord[]> {
  const [tickets, messages, reviews, privacy] = await Promise.all([
    read('support_tickets', 'id,created_at,reference,requester_id,order_id,branch_id,category,subject,description,status,priority,assigned_to,resolution_note,resolved_at'),
    read('support_messages', 'id,created_at,ticket_id,author_id,body,is_internal'),
    read('order_reviews', 'id,created_at,order_id,customer_id,service_rating,delivery_rating,overall_rating,feedback,moderation_status,response_text,responded_at'),
    read('privacy_requests', 'id,created_at,updated_at,profile_id,status,request_type,requested_at,decision_reason,decision_note,completed_at'),
  ])
  const byOrder = new Map(orders.filter(row => row.backendId).map(row => [row.backendId, row]))
  const byCustomer = new Map(customers.map(row => [row.id, row]))
  const ticketMessages = new Map<string, Row[]>()
  for (const message of messages) ticketMessages.set(message['ticket_id'], [...(ticketMessages.get(message['ticket_id']) ?? []), message])
  const result: DeskRecord[] = tickets.map(row => {
    const order = byOrder.get(row['order_id']), customer = byCustomer.get(row['requester_id'])
    const linked = ticketMessages.get(row['id']) ?? []
    return { id: row['id'], queue: 'support', branchId: row['branch_id'], personId: row['requester_id'], person: customer?.name ?? 'Customer', orderId: order?.id ?? '',
      subject: row['subject'], detail: row['description'], status: ({ open: 'Open', in_progress: 'In progress', resolved: 'Resolved', closed: 'Resolved' } as Record<string, string>)[row['status']] ?? row['status'],
      amount: 0, facts: [['Reference', row['reference']], ['Category', row['category']], ['Priority', row['priority']], ['Resolution', row['resolution_note'] ?? 'Pending']],
      messages: linked.filter(message => !message['is_internal']).map(message => ({ id: message['id'], body: message['body'], channel: 'In-app', status: 'Delivered' as const, at: message['created_at'], actor: message['author_id'] })),
      history: [{ at: row['created_at'], actor: 'Customer', status: 'Open', note: row['description'] }, ...linked.map(message => ({ at: message['created_at'], actor: message['author_id'], status: message['is_internal'] ? 'Internal note' : 'Response', note: message['body'] }))],
    }
  })
  for (const row of reviews) {
    const order = byOrder.get(row['order_id'])
    if (!order) continue
    result.push({ id: row['id'], queue: 'reviews', branchId: order.branchId, personId: row['customer_id'], person: byCustomer.get(row['customer_id'])?.name ?? order.snapshot.customer,
      orderId: order.id, subject: 'Order service review', detail: row['feedback'], status: row['response_text'] ? 'Responded' : 'Unread', amount: 0,
      facts: [['Service rating', `${row['service_rating']}/5`], ['Delivery rating', row['delivery_rating'] == null ? 'Not applicable' : `${row['delivery_rating']}/5`], ['Overall rating', `${row['overall_rating']}/5`], ['Moderation', row['moderation_status']]],
      history: [{ at: row['created_at'], actor: 'Customer', status: 'Submitted', note: row['feedback'] }, ...(row['responded_at'] ? [{ at: row['responded_at'], actor: 'Service desk', status: 'Responded', note: row['response_text'] }] : [])],
    })
  }
  for (const row of privacy) {
    const customer = byCustomer.get(row['profile_id'])
    if (!customer) continue
    result.push({ id: row['id'], queue: 'privacy', branchId: customer.branchId, personId: row['profile_id'], person: customer.name, orderId: '', subject: 'Account deletion request', updatedAt: row['updated_at'],
      detail: row['decision_note'] ?? 'Identity-verified customer privacy request.', status: row['status'].replace(/^./, (letter: string) => letter.toUpperCase()), amount: 0,
      facts: [['Requested', row['requested_at']], ['Decision', row['decision_reason'] ?? 'Pending']], history: [{ at: row['created_at'], actor: 'Customer', status: 'Requested', note: 'Deletion requested.' }],
    })
  }
  return result
}

export async function saveServiceDeskResponse(record: DeskRecord, body: string) {
  const message = body.trim()
  if (message.length < 5 || message.length > 1000) throw new Error('Enter a response of 5–1,000 characters.')
  const client = getSupabaseClient()
  const { data: auth, error: authError } = await client.auth.getUser()
  if (authError || !auth.user) throw new Error('Sign in again before responding.')
  const { data: profile, error: profileError } = await client.from('profiles').select('id').eq('auth_user_id', auth.user.id).maybeSingle()
  if (profileError || !profile?.id) throw new Error('Your staff profile could not be verified.')
  if (record.queue === 'support') {
    const { error } = await client.from('support_messages').insert({ ticket_id: record.id, author_id: profile.id, body: message, is_internal: false })
    if (error) throw error
  } else if (record.queue === 'reviews') {
    const { data, error } = await client.from('order_reviews').update({ response_text: message, responded_by: profile.id, responded_at: new Date().toISOString(), response_visibility: 'customer' })
      .eq('id', record.id).is('responded_at', null).select('id').maybeSingle()
    if (error) throw error
    if (!data) throw new Error('This review was already answered or is unavailable. Refresh the queue.')
  } else throw new Error('Responses are unavailable for this queue.')
}

export async function reviewPrivacyRequest(record: DeskRecord, action: 'acknowledge' | 'approve' | 'decline', reason: string) {
  if (record.queue !== 'privacy' || !record.updatedAt) throw new Error('Refresh this privacy request before reviewing it.')
  if (reason.trim().length < 5 || reason.trim().length > 1000) throw new Error('Enter a decision note of 5–1,000 characters.')
  const { error } = await getSupabaseClient().rpc('review_privacy_request', { p_request_id: crypto.randomUUID(), p_request: {
    privacy_request_id: record.id, action, reason: reason.trim(), expected_updated_at: record.updatedAt,
  } })
  if (error) throw error
}

export async function createSupportIssue(order: AdminOrder, category: string, description: string) {
  if (!order.backendId) throw new Error('Refresh this order before reporting an issue.')
  const detail = description.trim()
  if (detail.length < 10 || detail.length > 1000) throw new Error('Describe the issue in 10–1,000 characters.')
  const client = getSupabaseClient()
  const { data: auth, error: authError } = await client.auth.getUser()
  if (authError || !auth.user) throw new Error('Sign in again before reporting an issue.')
  const { data: profile, error: profileError } = await client.from('profiles').select('id').eq('auth_user_id', auth.user.id).maybeSingle()
  if (profileError || !profile?.id) throw new Error('Your staff profile could not be verified.')
  const { error } = await client.from('support_tickets').insert({
    reference: `ADM-${crypto.randomUUID()}`, requester_id: profile.id, order_id: order.backendId, branch_id: order.branchId,
    category, subject: category, description: detail, source_application: 'admin',
  })
  if (error) throw error
}
