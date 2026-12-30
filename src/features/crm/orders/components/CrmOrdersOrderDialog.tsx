import { useState } from 'react'
import type { AdminOrder } from '@/types/admin'
import { Dialog } from '../../components/CrmDialog'
import { CrmOrderSummary } from './CrmOrderSummary'
import { CrmOrdersPaymentDialog } from './CrmOrdersPaymentDialog'

export function CrmOrdersOrderDialog({ order, onClose }: { order: AdminOrder; onClose: () => void }) {
  const [collecting, setCollecting] = useState(false)
  return <Dialog title={order.id} onClose={onClose} className="crm-order-popup">
    <CrmOrderSummary key={order.id} order={order} showFinancials onCollect={() => setCollecting(true)} />
    {collecting && <CrmOrdersPaymentDialog order={order} onClose={() => setCollecting(false)} />}
  </Dialog>
}
