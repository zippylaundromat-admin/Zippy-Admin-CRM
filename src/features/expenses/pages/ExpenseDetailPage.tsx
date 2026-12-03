import { useNavigate, useParams } from 'react-router-dom'
import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { AdminFinanceWorkspace } from '@/features/admin/finance/AdminFinanceWorkspace'
export function ExpenseDetailPage() {
  const { id } = useParams(), navigate = useNavigate()
  return <><AdminBackButton to="/expenses">Expenses</AdminBackButton><AdminFinanceWorkspace key={id} kind="expense" initialId={id ?? ''} onCloseInitial={() => navigate('/expenses')} /></>
}
