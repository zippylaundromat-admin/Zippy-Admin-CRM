import { policyModules } from '../rules'
export function PolicyMatrix({ value, onChange }: { value: string; onChange?: (value: string) => void }) {
  const grants = value.split(',').filter(Boolean)
  return <fieldset className="m3-policy"><legend>Module access policy</legend><p>Manage includes viewing. This is a policy preview, not a live authorization boundary.</p>{policyModules.map((module) => { const level = grants.includes(`${module}:manage`) ? 'manage' : grants.includes(`${module}:view`) ? 'view' : 'none'; return <label key={module}><span>{module}</span><select aria-label={`${module} access`} value={level} disabled={!onChange} onChange={(event) => onChange?.([...grants.filter((grant) => !grant.startsWith(`${module}:`)), ...(event.target.value === 'none' ? [] : [`${module}:${event.target.value}`])].join(','))}><option value="none">No access</option><option value="view">View</option><option value="manage">Manage</option></select></label> })}</fieldset>
}
