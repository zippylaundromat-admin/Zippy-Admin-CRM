import { useState } from 'react'
import { useManagement } from '@/features/management/context/ManagementContext'
import { policyModules } from '@/features/management/rules'
import { text } from '@/features/management/types'
import { Panel, Field, Badge } from '@/components/admin/Primitives'
export function AccessSimulator() {
  const management = useManagement(), [roleId, setRoleId] = useState('ROLE-BM'), [module, setModule] = useState('staff'), [action, setAction] = useState('view'), role = management.state.records.permissions.find((row) => row.id === roleId), grants = role ? text(role, 'grants').split(',') : [], allowed = !!role && text(role, 'status') === 'Active' && (grants.includes(`${module}:manage`) || action === 'view' && grants.includes(`${module}:view`))
  return <Panel title="Access policy simulator" description="Saved policies are assigned to staff; this preview does not secure live data."><div className="m3-form-body admin-form-grid"><Field label="Role"><select value={roleId} onChange={(event) => setRoleId(event.target.value)}>{management.state.records.permissions.map((row) => <option key={row.id} value={row.id}>{text(row, 'name')}</option>)}</select></Field><Field label="Module"><select value={module} onChange={(event) => setModule(event.target.value)}>{policyModules.map((value) => <option key={value}>{value}</option>)}</select></Field><Field label="Action"><select value={action} onChange={(event) => setAction(event.target.value)}><option value="view">View</option><option value="manage">Manage</option></select></Field><div className="m3-simulator-result" role="status"><Badge tone={allowed ? 'green' : 'red'}>{allowed ? 'Allowed by this policy' : 'Not allowed by this policy'}</Badge></div></div></Panel>
}
