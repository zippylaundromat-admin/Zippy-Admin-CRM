import { getSupabaseClient } from '@/lib/supabase/client'

export interface AuditEvent {
  id: string
  occurred_at: string
  actor_id: string | null
  actor_name: string
  branch_id: string | null
  branch_name: string
  module: string
  action: string
  entity_type: string
  entity_id: string | null
  changed_fields: string[]
  before_snapshot: Record<string, unknown> | null
  after_snapshot: Record<string, unknown> | null
}

export interface AuditCursor {
  occurred_at: string
  id: string
}

export interface AuditFilters {
  branchId: string
  module: string
  date: string
  search: string
  limit: number
  before?: AuditCursor | null
  eventId?: string
}

export interface AuditPage {
  events: AuditEvent[]
  hasMore: boolean
  totalCount: number
  modules: string[]
}

type AuditPayload = {
  events?: unknown
  has_more?: unknown
  total_count?: unknown
  modules?: unknown
}

const asSnapshot = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null

function mapEvent(value: unknown): AuditEvent {
  const row = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  return {
    id: String(row['id'] ?? ''),
    occurred_at: String(row['occurred_at'] ?? ''),
    actor_id: typeof row['actor_id'] === 'string' ? row['actor_id'] : null,
    actor_name: String(row['actor_name'] ?? 'Unavailable actor'),
    branch_id: typeof row['branch_id'] === 'string' ? row['branch_id'] : null,
    branch_name: String(row['branch_name'] ?? 'Global'),
    module: String(row['module'] ?? 'unknown'),
    action: String(row['action'] ?? 'changed'),
    entity_type: String(row['entity_type'] ?? 'record'),
    entity_id: typeof row['entity_id'] === 'string' ? row['entity_id'] : null,
    changed_fields: Array.isArray(row['changed_fields'])
      ? row['changed_fields'].filter((field): field is string => typeof field === 'string')
      : [],
    before_snapshot: asSnapshot(row['before_snapshot']),
    after_snapshot: asSnapshot(row['after_snapshot']),
  }
}

function buildRequest(filters: AuditFilters, permissionAction: 'view' | 'export') {
  const request: Record<string, string | number> = {
    action: permissionAction,
    limit: filters.limit,
  }
  if (filters.branchId !== 'all') request['branch_id'] = filters.branchId
  if (filters.module !== 'All') request['module'] = filters.module
  if (filters.search.trim()) request['search'] = filters.search.trim()
  if (filters.before) {
    request['before_at'] = filters.before.occurred_at
    request['before_id'] = filters.before.id
  }
  if (filters.eventId) request['event_id'] = filters.eventId
  if (filters.date) {
    const start = new Date(`${filters.date}T00:00:00+05:30`)
    const end = new Date(start.getTime() + 24 * 60 * 60 * 1000)
    request['from_at'] = start.toISOString()
    request['to_at'] = end.toISOString()
  }
  return request
}

export async function readAuditEvents(
  filters: AuditFilters,
  permissionAction: 'view' | 'export' = 'view',
): Promise<AuditPage> {
  const { data, error } = await getSupabaseClient().rpc('list_audit_events', {
    p_request: buildRequest(filters, permissionAction),
    p_request_id: null,
  })
  if (error) throw new Error(error.message || 'Audit records could not be loaded.')
  const payload = (data ?? {}) as AuditPayload
  const rawEvents = Array.isArray(payload.events) ? payload.events : []
  return {
    events: rawEvents.map(mapEvent).filter(event => !!event.id),
    hasMore: payload.has_more === true,
    totalCount: Number.isFinite(Number(payload.total_count)) ? Number(payload.total_count) : 0,
    modules: Array.isArray(payload.modules)
      ? payload.modules.filter((module): module is string => typeof module === 'string')
      : [],
  }
}

export async function readAuditExport(filters: Omit<AuditFilters, 'before' | 'limit' | 'eventId'>) {
  const rows: AuditEvent[] = []
  let before: AuditCursor | null = null
  while (true) {
    const page = await readAuditEvents({ ...filters, before, limit: 500 }, 'export')
    rows.push(...page.events)
    if (!page.hasMore || !page.events.length) return rows
    const last = page.events[page.events.length - 1]!
    before = { occurred_at: last.occurred_at, id: last.id }
  }
}

export async function readAuditEvent(eventId: string, branchId: string): Promise<AuditEvent | null> {
  const page = await readAuditEvents({
    branchId,
    module: 'All',
    date: '',
    search: '',
    limit: 1,
    eventId,
  })
  return page.events[0] ?? null
}
