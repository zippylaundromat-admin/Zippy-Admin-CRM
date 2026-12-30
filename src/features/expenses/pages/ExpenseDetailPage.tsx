import { useNavigate, useParams } from 'react-router-dom'
import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { LiveFinanceWorkspace } from '@/features/branch-finance/LiveFinanceWorkspace'
export function ExpenseDetailPage() {
  const { id } = useParams(), navigate = useNavigate()
  return <><AdminBackButton to="/expenses">Expenses</AdminBackButton><LiveFinanceWorkspace key={id} workspace="admin" kind="expense" initialId={id ?? ''} onCloseInitial={() => navigate('/expenses')} /></>
}
