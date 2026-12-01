import { EntityPage } from '@/features/management/components/EntityPage'
import { permissionsDefinition } from '../data/definition'
import { AccessSimulator } from '../components/AccessSimulator'
export function PermissionsPage() { return <EntityPage definition={permissionsDefinition}><AccessSimulator /></EntityPage> }
