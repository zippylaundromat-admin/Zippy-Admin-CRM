import { Link } from 'react-router-dom'
import { EntityDetail } from '@/features/management/components/EntityDetail'
import { PolicyMatrix } from '@/features/management/components/PolicyMatrix'
import { Panel } from '@/components/admin/Primitives'
import { useManagement } from '@/features/management/context/ManagementContext'
import { text } from '@/features/management/types'
import { permissionsDefinition } from '../data/definition'
export function RoleDetailPage() {
  const management = useManagement()
  return <EntityDetail definition={permissionsDefinition} tools={(row) => <Panel title="Policy & assigned staff"><div className="m3-form-body"><PolicyMatrix value={text(row, 'grants')} /><div className="m3-link-list">{management.state.records.staff.filter((person) => text(person, 'roleId') === row.id).map((person) => <Link key={person.id} to={`/staff/${person.id}`}>{text(person, 'name')}</Link>)}</div></div></Panel>} />
}
