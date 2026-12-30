import { AdminSkeleton } from '@/components/admin/Primitives'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { registerAdminRefresh } from '@/features/admin/context/adminRefreshRegistry'
import { useAdminAccess } from '@/features/auth/utils/AdminAccessContext'
import { PageHeading, Panel, SearchBox, Badge, EmptyState } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { exportCsv } from '@/utils/exportCsv'
import {
  readAuditEvents,
  readAuditExport,
  type AuditCursor,
  type AuditEvent,
  type AuditPage,
} from '../data/auditRepository'

const pageSizes = [25, 50, 100]
const dateFormatter = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short',
})
const readable = (value: string) => value.replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase())

function auditRowTime(value: string) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Time unavailable' : `${dateFormatter.format(date)} IST`
}

export function AuditLogsPage() {
  const admin = useAdmin()
  const session = useAdminAccess()
  const [query, setQuery] = useState('')
  const [module, setModule] = useState('All')
  const [date, setDate] = useState('')
  const [pageSize, setPageSize] = useState(25)
  const [pageIndex, setPageIndex] = useState(0)
  const [cursors, setCursors] = useState<(AuditCursor | null)[]>([null])
  const [page, setPage] = useState<AuditPage>({ events: [], hasMore: false, totalCount: 0, modules: [] })
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState('')
  const [exportError, setExportError] = useState('')
  const requestSequence = useRef(0)

  const cursor = cursors[pageIndex] ?? null
  const load = useCallback(async () => {
    const request = ++requestSequence.current
    setLoading(true)
    setError('')
    try {
      const nextPage = await readAuditEvents({
        branchId: admin.branchId,
        module,
        date,
        search: query,
        limit: pageSize,
        before: cursor,
      })
      if (request === requestSequence.current) setPage(nextPage)
      return true
    } catch (problem) {
      if (request === requestSequence.current) {
        setError(problem instanceof Error ? problem.message : 'Audit records could not be loaded.')
        setPage({ events: [], hasMore: false, totalCount: 0, modules: [] })
      }
      return false
    } finally {
      if (request === requestSequence.current) setLoading(false)
    }
  }, [admin.branchId, cursor, date, module, pageSize, query])

  useEffect(() => {
    void load()
    const unregister = registerAdminRefresh(load)
    return () => { requestSequence.current++; unregister() }
  }, [load])

  const canExport = session.superAdmin || session.grants.some(grant =>
    grant.module === 'audit' && grant.action === 'export' &&
    (admin.branchId === 'all' || grant.branchId === null || grant.branchId === admin.branchId))

  function resetPage() {
    setCursors([null])
    setPageIndex(0)
  }

  async function exportRecords() {
    if (!canExport) return
    setExporting(true)
    setExportError('')
    try {
      const rows = await readAuditExport({
        branchId: admin.branchId,
        module,
        date,
        search: query,
      })
      exportCsv(
        'zippy-audit-log.csv',
        ['ID', 'Timestamp (IST)', 'Actor', 'Branch', 'Module', 'Action', 'Record type', 'Record ID', 'Changed fields', 'Before (sanitized)', 'After (sanitized)'],
        rows.map(row => [
          row.id, auditRowTime(row.occurred_at), row.actor_name, row.branch_name,
          row.module, row.action, row.entity_type, row.entity_id ?? '', row.changed_fields.join('; '),
          JSON.stringify(row.before_snapshot ?? {}), JSON.stringify(row.after_snapshot ?? {}),
        ]),
      )
    } catch (problem) {
      setExportError(problem instanceof Error ? problem.message : 'Audit records could not be exported.')
    } finally {
      setExporting(false)
    }
  }

  function nextPage() {
    const last = page.events[page.events.length - 1]
    if (!last || !page.hasMore) return
    setCursors(previous => [...previous.slice(0, pageIndex + 1), { occurred_at: last.occurred_at, id: last.id }])
    setPageIndex(index => index + 1)
  }

  function previousPage() {
    if (pageIndex === 0) return
    setPageIndex(index => index - 1)
  }

  const pageCount = Math.max(1, Math.ceil(page.totalCount / pageSize))
  const firstRecord = page.totalCount ? pageIndex * pageSize + 1 : 0
  const lastRecord = firstRecord ? firstRecord + page.events.length - 1 : 0

  return <>
    <PageHeading
      eyebrow="ADMIN SECURITY & ACTIVITY"
      title="Audit logs."
      description="Append-only workspace activity from Supabase, with branch-scoped access and sanitized change details."
      actions={<Button variant="secondary" disabled={!canExport || exporting || loading || !page.totalCount} onClick={() => void exportRecords()}>
        {exporting ? 'Preparing export…' : 'Export audit records'}
      </Button>}
    />
    <Panel title="Workspace activity" description={`${page.totalCount.toLocaleString('en-IN')} matching entries · newest changes first`}>
      <div className="admin-toolbar">
        <SearchBox value={query} onChange={value => { setQuery(value); resetPage() }} label="Search audit logs" placeholder="Actor, branch, action, module or record…" />
        <select aria-label="Filter audit module" value={module} onChange={event => { setModule(event.target.value); resetPage() }}>
          <option value="All">All modules</option>
          {page.modules.map(value => <option key={value} value={value}>{readable(value)}</option>)}
        </select>
        <label className="m3-inline-label">Date (IST)
          <input type="date" aria-label="Filter audit date in IST" value={date} onChange={event => { setDate(event.target.value); resetPage() }} />
        </label>
        <button type="button" className="admin-text-button" onClick={() => { setQuery(''); setModule('All'); setDate(''); resetPage() }}>Clear filters</button>
      </div>

      {error && <p className="admin-callout" role="alert">Unable to load audit records: {error} <button type="button" className="admin-text-button" onClick={() => void load()}>Retry</button></p>}
      {exportError && <p className="admin-callout" role="alert">Export failed: {exportError}</p>}
      {loading ? <AdminSkeleton variant="table" /> : page.events.length ? <div className="admin-table-wrap">
        <div className="admin-table-scroll" role="region" aria-label="Supabase audit records" tabIndex={0}>
          <table className="admin-table">
            <caption className="sr-only">Supabase audit records</caption>
            <thead><tr><th scope="col">When / actor</th><th scope="col">Branch</th><th scope="col">Module</th><th scope="col">Activity</th><th scope="col">Change record</th></tr></thead>
            <tbody>{page.events.map(row => <AuditTableRow key={row.id} row={row} />)}</tbody>
          </table>
        </div>
        <footer className="admin-pagination">
          <span>{firstRecord}–{lastRecord} of {page.totalCount.toLocaleString('en-IN')} records</span>
          <div>
            <label htmlFor="audit-page-size">Rows</label>
            <select id="audit-page-size" value={pageSize} onChange={event => { setPageSize(Number(event.target.value)); resetPage() }}>
              {pageSizes.map(size => <option key={size} value={size}>{size}</option>)}
            </select>
            <button type="button" aria-label="Previous page" disabled={pageIndex === 0 || loading} onClick={previousPage}><Icon name="chevron" className="rotate-180" size={16} /></button>
            <span>{pageIndex + 1} / {pageCount}</span>
            <button type="button" aria-label="Next page" disabled={!page.hasMore || loading} onClick={nextPage}><Icon name="chevron" size={16} /></button>
          </div>
        </footer>
      </div> : <EmptyState title={error ? 'Audit records are unavailable.' : 'No audit records match these filters.'} description={error ? 'Retry the secure Supabase request.' : 'Try another date, module or search term.'} />}
    </Panel>
  </>
}

function AuditTableRow({ row }: { row: AuditEvent }) {
  return <tr>
    <td data-label="When / actor"><span className="admin-cell-stack"><strong>{auditRowTime(row.occurred_at)}</strong><small>{row.actor_name}</small></span></td>
    <td data-label="Branch">{row.branch_name}</td>
    <td data-label="Module"><Badge>{readable(row.module)}</Badge></td>
    <td data-label="Activity"><span className="admin-cell-stack"><strong>{readable(row.action)}</strong><small>{readable(row.entity_type)}{row.entity_id ? ` · ${row.entity_id}` : ''}</small></span></td>
    <td data-label="Change record"><Link className="admin-text-button" to={`/audit-logs/${row.id}`}>View before / after</Link></td>
  </tr>
}
