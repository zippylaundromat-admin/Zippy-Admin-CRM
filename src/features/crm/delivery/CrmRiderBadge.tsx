import type { DeliveryTask } from '@/types/admin'
import { useCrmRiders } from './CrmRiderProvider'
import './crm-rider-status.css'

export function CrmRiderBadge({ task }: { task: DeliveryTask }) {
  const riders = useCrmRiders(), status = riders.statusFor(task)
  return <span className={`crm-rider-status is-${status.toLowerCase().replace(/ /g, '-')}`}>{status}</span>
}
