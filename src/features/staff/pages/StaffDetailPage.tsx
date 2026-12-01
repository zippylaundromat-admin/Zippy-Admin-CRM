import { EntityDetail } from '@/features/management/components/EntityDetail'
import { staffDefinition } from '../data/definition'
import { StaffOperations } from '../components/StaffOperations'
export function StaffDetailPage() { return <EntityDetail definition={staffDefinition} tools={(row) => <StaffOperations staffId={row.id} />} /> }
