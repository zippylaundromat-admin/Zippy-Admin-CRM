import { FinanceWorkspace } from '@/features/branch-finance/FinanceWorkspace'
import { useFinanceContext } from '@/features/branch-finance/useFinanceContext'
import { useCrmAccess } from '../../access/CrmAccessContext'
import { useCrm } from '../../context/CrmContext'
export function CrmIncomePage() {
  const access = useCrmAccess(), crm = useCrm(), finance = useFinanceContext('CRM', access.can('income', 'manage'))
  return <FinanceWorkspace context={finance.context} branchId={finance.branchId} kind="income" from={crm.from} to={crm.date} search={crm.search} importError={finance.importError} notify={finance.notify} />
}
