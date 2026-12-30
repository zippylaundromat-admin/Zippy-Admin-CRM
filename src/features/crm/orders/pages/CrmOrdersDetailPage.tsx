import { useParams } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { CrmPanel, CrmSkeleton } from '../../components/CrmPrimitives'
import { CrmMissing, CrmRecordHeader } from '../../components/CrmRecordHeader'
import { CrmOrderSummary } from '../components/CrmOrderSummary'

export function CrmOrdersDetailPage() {
  const { id } = useParams()
  const admin = useAdmin()
  const order = admin.state.orders.find(row => row.id === id || row.backendId === id)
  if (!order) return admin.ordersLoading ? <CrmPanel title="Order details"><CrmSkeleton variant="detail" rows={6} /></CrmPanel> : admin.ordersError ? <CrmPanel title="Order unavailable"><p className="crm-error" role="alert">{admin.ordersError}</p></CrmPanel> : <CrmMissing label="order" />
  return <>
    <CrmRecordHeader title={order.id} description={order.snapshot.branch} back="/crm/orders" backLabel="Order book" />
    <CrmPanel title="Order details">
      <CrmOrderSummary key={order.id} order={order} showFinancials />
    </CrmPanel>
  </>
}
