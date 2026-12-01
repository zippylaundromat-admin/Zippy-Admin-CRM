import { EntityPage } from '@/features/management/components/EntityPage'
import { staffDefinition } from '../data/definition'
import { StaffOperations } from '../components/StaffOperations'
export function StaffPage() { return <EntityPage definition={staffDefinition}><StaffOperations /></EntityPage> }
