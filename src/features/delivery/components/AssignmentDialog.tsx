import { useState, type FormEvent } from 'react'
import type { DeliveryTask } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/admin/Primitives'
import { dayKey, shiftDay } from '@/utils/date'
import { assignDeliveryTask } from '../data/deliveryRepository'
export function AssignmentDialog({
  initial,
  orderId = '',
  onClose,
}: {
  initial: DeliveryTask | null
  orderId?: string
  onClose: () => void
}) {
  const admin = useAdmin(),
    [selected, setSelected] = useState(initial?.orderId ?? orderId),
    [kind, setKind] = useState<DeliveryTask['kind']>(
      initial?.kind ??
        (admin.state.orders.find((row) => row.id === orderId)?.status ===
        'Pending'
          ? 'Pickup'
          : 'Delivery'),
    ),
    [agentId, setAgentId] = useState(initial?.agentId ?? ''),
    [date, setDate] = useState(
      initial?.date && initial.date >= dayKey() ? initial.date : dayKey(),
    ),
    [window, setWindow] = useState<DeliveryTask['window']>(
      initial?.window ?? 'Morning · 9 AM–12 PM',
    ),
    [notes, setNotes] = useState(initial?.notes ?? ''),
    [error, setError] = useState('')
  const order = admin.state.orders.find((row) => row.id === selected)
  const eligible = admin.state.orders.filter(
    (row) =>
      row.mode === 'Pickup & delivery' &&
      (admin.branchId === 'all' ||
        row.branchId === admin.branchId ||
        row.id === orderId ||
        row.id === initial?.orderId) &&
      (kind === 'Pickup'
        ? row.status === 'Pending'
        : ['Ready', 'Out for delivery'].includes(row.status)) &&
      !admin.state.deliveries.some(
        (task) =>
          task.id !== initial?.id &&
          task.orderId === row.id &&
          task.kind === kind &&
          ['Scheduled', 'On route'].includes(task.status),
      ),
  )
  const agents = admin.state.agents.filter(
    (row) => row.branchId === order?.branchId && row.status === 'Available',
  )
  async function submit(event: FormEvent) {
    event.preventDefault()
    const selectedOrder = admin.state.orders.find((row) => row.id === selected)
    if (!selectedOrder || !agentId) {
      setError('Choose an order and an available branch rider.')
      return
    }
    try {
      await assignDeliveryTask({
        orderId: selectedOrder.backendId || selectedOrder.id,
        branchId: selectedOrder.branchId,
        kind,
        agentId,
        date,
        window,
        notes,
        orderVersion: selectedOrder.version ?? 1,
        task: initial,
      })
      await admin.refreshOrders()
      onClose()
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Unable to save the Supabase delivery assignment.')
    }
  }
  return (
    <Dialog
      title={initial ? 'Reassign this route task' : 'Put care on the move.'}
      onClose={onClose}
      className="admin-dialog"
    >
      <form className="admin-dialog-body" onSubmit={submit}>
        <Field label="Task type">
          <select
            value={kind}
            disabled={!!initial}
            onChange={(event) => {
              setKind(event.target.value as typeof kind)
              setSelected('')
              setAgentId('')
            }}
          >
            <option>Pickup</option>
            <option>Delivery</option>
          </select>
        </Field>
        <Field label="Order">
          <select
            required
            disabled={!!initial}
            value={selected}
            onChange={(event) => {
              setSelected(event.target.value)
              setAgentId('')
            }}
          >
            <option value="">Choose an eligible order</option>
            {initial &&
              order &&
              !eligible.some((row) => row.id === order.id) && (
                <option value={order.id}>
                  {order.id} · {order.snapshot.customer}
                </option>
              )}
            {eligible.map((row) => (
              <option key={row.id} value={row.id}>
                {row.id} · {row.snapshot.customer} · {row.snapshot.branch}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Branch rider">
          <select
            required
            value={agentId}
            onChange={(event) => setAgentId(event.target.value)}
          >
            <option value="">Choose a rider</option>
            {agents.map((agent) => {
              const load = admin.state.deliveries.filter(
                (task) =>
                  task.id !== initial?.id &&
                  task.agentId === agent.id &&
                  ['Scheduled', 'On route'].includes(task.status),
              ).length
              return (
                <option
                  key={agent.id}
                  value={agent.id}
                  disabled={load >= agent.capacity}
                >
                  {agent.name} · {load}/{agent.capacity} active
                </option>
              )
            })}
          </select>
        </Field>
        <div className="admin-form-grid">
          <Field label="Route date (IST)">
            <input
              type="date"
              required
              min={dayKey()}
              max={shiftDay(dayKey(), 14)}
              value={date}
              onChange={(event) => setDate(event.target.value)}
            />
          </Field>
          <Field label="Window (IST)">
            <select
              value={window}
              onChange={(event) =>
                setWindow(event.target.value as typeof window)
              }
            >
              <option>Morning · 9 AM–12 PM</option>
              <option>Afternoon · 12–4 PM</option>
              <option>Evening · 4–8 PM</option>
            </select>
          </Field>
        </div>
        <Field label="Rider notes (optional)">
          <textarea
            rows={2}
            maxLength={300}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
          />
        </Field>
        <p className="admin-callout">
          If no rider appears, this branch has no available rider in the Supabase
          roster. Only available riders in the order’s active branch can be
          assigned, within their capacity. No rider is contacted. Branch
          drop-offs do not need assignments.
        </p>
        {error && (
          <p className="admin-form-error" role="alert">
            {error}
          </p>
        )}
        <div className="admin-form-actions">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Save assignment</Button>
        </div>
      </form>
    </Dialog>
  )
}
