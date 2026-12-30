import { CrmSkeleton, CrmSkeletonBar } from '@/features/crm/components/CrmPrimitives'
import { LiveFinanceWorkspace } from '@/features/branch-finance/LiveFinanceWorkspace'
import { useCrmAccess } from '../../access/CrmAccessContext'
export function CrmIncomePage() { return <LiveFinanceWorkspace workspace="crm" kind="income" crmAccess={useCrmAccess()} crmLoadingFallback={<CrmSkeleton variant="rows" rows={5} />} crmLoadingValue={<CrmSkeletonBar />} /> }
