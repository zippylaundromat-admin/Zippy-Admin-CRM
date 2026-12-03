import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { useState, type ReactNode } from 'react'
import { useParams } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { PageHeading, Panel, DetailList, StatusBadge, EmptyState } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { useManagement } from '../context/ManagementContext'
import type { ModuleDefinition, RecordRow } from '../types'
import { text } from '../types'
import { editable } from './EntityPage'
import { RecordEditor } from './RecordEditor'
import { offerStatus } from '../rules'
export function EntityDetail({ definition, tools }: { definition: ModuleDefinition; tools?: (row: RecordRow) => ReactNode }) {
  const { id } = useParams<'id'>(), admin = useAdmin(), management = useManagement(), [editing, setEditing] = useState(false), row = management.state.records[definition.key].find((item) => item.id === id)
  if (!row) return <EmptyState as="h1" title="This record isn’t here." action={<AdminBackButton to={`/${definition.key}`}>Back to directory</AdminBackButton>} />
  return <><AdminBackButton to={`/${definition.key}`}>Back to {definition.key}</AdminBackButton><PageHeading eyebrow={`${definition.singular.toUpperCase()} · ${row.id}`} title={text(row, 'name')} description="A clear record, with every detail in one place." actions={<><StatusBadge status={definition.key === 'offers' ? offerStatus(row) : text(row, 'status')} />{editable(definition.key, row) && <Button onClick={() => setEditing(true)}>Edit {definition.singular}</Button>}</>} /><Panel title="Record essentials"><DetailList items={definition.fields.map((field) => [field.key === 'stock' ? 'Current stock' : field.label, field.key === 'branchId' ? text(row, 'branchId') === 'all' ? 'All branches' : admin.state.branches.find((branch) => branch.id === text(row, field.key))?.name ?? '—' : field.key === 'roleId' ? text(management.state.records.permissions.find((role) => role.id === text(row, field.key)) ?? { id: '' }, 'name') : text(row, field.key) || 'Not recorded'])} /></Panel>{tools?.(row)}{editing && <RecordEditor definition={definition} initial={row} onClose={() => setEditing(false)} />}</>
}
