import { CrmSkeleton, CrmSkeletonBar } from '@/features/crm/components/CrmPrimitives'
import { LiveFinanceWorkspace } from '@/features/branch-finance/LiveFinanceWorkspace'
import { useCrmAccess } from '../../access/CrmAccessContext'
export function CrmExpensesPage() { return <LiveFinanceWorkspace workspace="crm" kind="expense" crmAccess={useCrmAccess()} crmLoadingFallback={<CrmSkeleton variant="rows" rows={5} />} crmLoadingValue={<CrmSkeletonBar />} /> }
