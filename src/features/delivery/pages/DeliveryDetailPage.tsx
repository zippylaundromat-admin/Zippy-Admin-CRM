import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { HandoverDialog } from '../components/HandoverDialog'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import {
  PageHeading,
  Panel,
  DetailList,
  StatusBadge,
  EmptyState,
} from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { PaymentDialog } from '@/features/payments/components/PaymentDialog'
import { AssignmentDialog } from '../components/AssignmentDialog'
import { DeliveryActionDialog } from '../components/DeliveryActionDialog'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { money, displayDate } from '@/utils/date'
export function DeliveryDetailPage() {
  const { id } = useParams<'id'>(),
    admin = useAdmin(),
    task = admin.state.deliveries.find((row) => row.id === id),
    [assign, setAssign] = useState(false),
    [pay, setPay] = useState(false),
    [handover, setHandover] = useState(false),
    [action, setAction] = useState<
      'start' | 'complete' | 'fail' | 'cancel' | null
    >(null)
  if (!task)
    return (
      <EmptyState
        as="h1"
        title="This delivery task isn’t here."
        action={<AdminBackButton to="/delivery">Back to delivery operations</AdminBackButton>}
      />
    )
  const order = admin.state.orders.find((row) => row.id === task.orderId)!,
    agent = admin.state.agents.find((row) => row.id === task.agentId)!,
    active = ['Scheduled', 'On route'].includes(task.status)
  return (
    <>
      <AdminBackButton to="/delivery">
        Back to delivery operations
      </AdminBackButton>
      <PageHeading
        eyebrow={`${task.kind.toUpperCase()} · ${order.snapshot.branch}`}
        title={task.id}
        description={`${order.snapshot.customer} · ${displayDate(task.date)} · ${task.window}`}
        actions={
          <>
            <StatusBadge status={task.status} />
            {task.status === 'Scheduled' && (
              <Button variant="secondary" onClick={() => setAssign(true)}>
                Reassign
              </Button>
            )}
            {active && (
              <Button
                onClick={() =>
                  task.status === 'On route' && !task.handover ? setHandover(true) : setAction(task.status === 'Scheduled' ? 'start' : 'complete')
                }
              >
                {task.status === 'Scheduled'
                  ? 'Start route'
                  : !task.handover ? 'Verify customer handover' : task.kind === 'Pickup' ? 'Confirm branch receipt' : 'Complete delivery'}
              </Button>
            )}
          </>
        }
      />
      <div className="admin-two-column">
        <Panel title="The route, clearly in view">
          <DetailList
            items={[
              [
                'Order',
                <Link key="order" to={`/orders/${order.id}`}>
                  {order.id}
                </Link>,
              ],
              ['Customer', order.snapshot.customer],
              ['Phone', order.snapshot.phone],
              ['Address', order.snapshot.address],
              ['Rider', `${agent.name} · ${agent.phone}`],
              ['Branch', order.snapshot.branch],
              ['Schedule', `${displayDate(task.date)} · ${task.window}`],
              ['Rider notes', task.notes || 'No additional notes'],
              ['Balance to collect', money(orderDue(order))],
              ['Customer handover', task.handover ? `OTP verified · ${displayDate(task.handover.verifiedAt)} · ${task.handover.actor}` : task.status === 'Completed' ? 'Historical record · verification evidence unavailable' : 'Awaiting customer OTP'],
              ...(task.handover && task.kind === 'Pickup' ? [['Pickup evidence', `${task.handover.garments} garments · ${task.handover.bags} bags · Photo reference: ${task.handover.photo}`] as [string, string], ['Branch receipt', task.branchReceivedAt ? displayDate(task.branchReceivedAt) : 'Awaiting branch handover'] as [string, string]] : []),
            ]}
          />
          <div className="ops-inline-actions">
            {orderDue(order) > 0 && (
              <Button onClick={() => setPay(true)}>Record collection</Button>
            )}
            {active && !task.handover && (
              <>
                <Button variant="secondary" onClick={() => setAction('fail')}>
                  Failed attempt
                </Button>
                <Button variant="ghost" onClick={() => setAction('cancel')}>
                  Cancel task
                </Button>
              </>
            )}
          </div>
        </Panel>
        <Panel
          title="Assignment history"
          description="Status updates stay connected to the order."
        >
          <ol className="ops-timeline">
            {[...task.history].reverse().map((event) => (
              <li key={event.id}>
                <span />
                <div>
                  <strong>{event.title}</strong>
                  <p>{event.detail}</p>
                  <small>
                    {displayDate(event.at)} · {event.actor}
                  </small>
                </div>
              </li>
            ))}
          </ol>
        </Panel>
      </div>
      {handover && <HandoverDialog taskId={task.id} onClose={() => setHandover(false)} />}
      {assign && (
        <AssignmentDialog initial={task} onClose={() => setAssign(false)} />
      )}
      {pay && (
        <PaymentDialog orderId={order.id} onClose={() => setPay(false)} />
      )}
      {action && (
        <DeliveryActionDialog
          taskId={task.id}
          action={action}
          onClose={() => setAction(null)}
        />
      )}
    </>
  )
}
