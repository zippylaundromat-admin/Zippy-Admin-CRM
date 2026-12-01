import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useManagement } from '@/features/management/context/ManagementContext'
import type { AuditEntry } from '@/features/management/types'
import { PageHeading, Panel, SearchBox, Badge } from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { Button } from '@/components/ui/Button'
import { exportCsv } from '@/utils/exportCsv'
import { dayKey } from '@/utils/date'
export function AuditLogsPage() {
  const admin = useAdmin(), management = useManagement(), [query, setQuery] = useState(''), [module, setModule] = useState('All'), [date, setDate] = useState('')
  const rows = management.state.audit.filter((row) => (admin.branchId === 'all' || row.branchId === 'all' || row.branchId === admin.branchId) && (module === 'All' || row.module === module) && (!date || dayKey(new Date(row.at)) === date) && `${row.actor} ${row.module} ${row.action} ${row.entityId}`.toLowerCase().includes(query.trim().toLowerCase()))
  const columns: Column<AuditEntry>[] = [{ key: 'at', label: 'When / actor', render: (row) => <span className="admin-cell-stack"><strong>{dayKey(new Date(row.at))} · {new Date(row.at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' })}</strong><small>{row.actor}</small></span> }, { key: 'module', label: 'Module', render: (row) => <Badge>{row.module}</Badge> }, { key: 'action', label: 'Activity', render: (row) => <span className="admin-cell-stack"><strong>{row.action}</strong><small>{row.entityId}</small></span> }, { key: 'detail', label: 'Change record', render: (row) => <Link className="admin-text-button" to={`/audit-logs/${row.id}`}>View before / after</Link> }]
  return <><PageHeading eyebrow="A CLEARER TRAIL OF CHANGE" title="Audit logs." description="Read-only activity records for this in-memory workspace, including Parts 1–3 changes." actions={<Button variant="secondary" onClick={() => exportCsv('zippy-audit-log.csv', ['ID', 'Time', 'Actor', 'Module', 'Action', 'Record', 'Before', 'After'], rows.map((row) => [row.id, row.at, row.actor, row.module, row.action, row.entityId, row.before, row.after]))}>Export audit records</Button>} /><Panel title="Workspace activity" description={`${rows.length} matching entries · This local log is not a production tamper-proof audit service.`}><div className="admin-toolbar"><SearchBox value={query} onChange={setQuery} label="Search audit logs" placeholder="Actor, action, module or record…" /><select aria-label="Filter audit module" value={module} onChange={(event) => setModule(event.target.value)}><option>All</option>{[...new Set(management.state.audit.map((row) => row.module))].map((value) => <option key={value}>{value}</option>)}</select><input type="date" aria-label="Filter audit date" value={date} onChange={(event) => setDate(event.target.value)} /><button type="button" className="admin-text-button" onClick={() => { setQuery(''); setModule('All'); setDate('') }}>Clear filters</button></div><DataTable rows={rows} columns={columns} label="Workspace audit logs" /></Panel></>
}
