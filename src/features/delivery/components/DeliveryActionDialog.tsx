import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { useState, type FormEvent } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/admin/Primitives'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { money } from '@/utils/date'
import { cancelDeliveryOrder, updateDeliveryTask } from '../data/deliveryRepository'
export function DeliveryActionDialog({
  taskId,
  action,
  onClose,
}: {
  taskId: string
  action: 'start' | 'complete' | 'fail' | 'cancel'
  onClose: () => void
}) {
  const admin = useAdmin(),
    task = admin.state.deliveries.find((row) => row.id === taskId),
    order = admin.state.orders.find((row) => row.id === task?.orderId)
  const [reason, setReason] = useState(''),
    [allowDue, setAllowDue] = useState(false),
    [branchReceived, setBranchReceived] = useState(false),
    [error, setError] = useState('')
  if (!task || !order) return null
  const currentTask = task, currentOrder = order
  async function submit(event: FormEvent) {
    event.preventDefault()
    try {
      if (action === 'cancel') {
        await cancelDeliveryOrder(currentOrder, reason)
        await admin.refreshOrders()
        onClose()
        return
      }
      const backendAction = action === 'complete' && currentTask.kind === 'Pickup' ? 'branch_receive' : action
      const backendReason = allowDue ? 'Admin approved completion with outstanding balance.' : reason
      await updateDeliveryTask(currentTask, backendAction, backendReason)
      await admin.refreshOrders()
      onClose()
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Unable to update the Supabase delivery assignment.')
    }
  }
  return (
    <Dialog
      title={`${action === 'start' ? 'Start' : action === 'complete' ? 'Complete' : action === 'fail' ? 'Record failed attempt for' : 'Cancel'} ${task.id}`}
      onClose={onClose}
      className="admin-dialog"
    >
      <form className="admin-dialog-body" onSubmit={submit}>
        <p>
          {task.kind} · {order.snapshot.customer} · {order.id}
        </p>
        {['fail', 'cancel'].includes(action) && (
          <Field label="Reason">
            <textarea
              required
              minLength={3}
              maxLength={300}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
        )}
        {action === 'complete' && task.kind === 'Pickup' && <label className="ops-acknowledgement"><input type="checkbox" required checked={branchReceived} onChange={event => setBranchReceived(event.target.checked)} /><span>I confirm the branch has received {task.handover?.bags ?? order.bagCount} bags from the rider. Cleaning starts after this handover.</span></label>}
        {action === 'complete' &&
          task.kind === 'Delivery' &&
          orderDue(order) > 0 && (
            <label className="ops-acknowledgement">
              <input
                type="checkbox"
                required
                checked={allowDue}
                onChange={(event) => setAllowDue(event.target.checked)}
              />
              <span>
                I acknowledge {money(orderDue(order))} is outstanding and want
                to complete this delivery with dues remaining.
              </span>
            </label>
          )}
        <p className="admin-callout">
          This updates the Supabase assignment through its protected delivery workflow.
        </p>
        {error && (
          <p className="admin-form-error" role="alert">
            {error}
          </p>
        )}
        <div className="admin-form-actions">
          <AdminBackButton onClick={onClose}>Go back</AdminBackButton>
          <Button type="submit">Confirm action</Button>
        </div>
      </form>
    </Dialog>
  )
}
