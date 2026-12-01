import { EntityDetail } from '@/features/management/components/EntityDetail'
import { expensesDefinition } from '../data/definition'
import { ExpenseActions } from '../components/ExpenseActions'
export function ExpenseDetailPage() { return <EntityDetail definition={expensesDefinition} tools={(row) => <ExpenseActions row={row} />} /> }
