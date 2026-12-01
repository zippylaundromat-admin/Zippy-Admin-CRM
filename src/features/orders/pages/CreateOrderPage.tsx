import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { NewOrderInput } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { PageHeading, Panel, Field, Badge } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { dayKey, shiftDay, makeId, money } from '@/utils/date'
import { priceOrder } from '../utils/orderPricing'
export function CreateOrderPage() {
  const admin = useAdmin(),
    navigate = useNavigate()
  const activeItems = admin.state.catalogue.filter(
    (row) => row.status === 'Active',
  )
  const activeCustomers = admin.state.customers.filter(
    (row) => row.status === 'Active',
  )
  const [id] = useState(() => makeId('ZP'))
  const [draft, setDraft] = useState<NewOrderInput>(() => ({
    branchId:
      admin.state.branches.find(
        (row) => row.id === admin.branchId && row.status === 'Active',
      )?.id ??
      admin.state.branches.find((row) => row.status === 'Active')?.id ??
      '',
    customerId: activeCustomers[0]?.id ?? '',
    lines: activeItems[0]
      ? [{ itemId: activeItems[0].id, quantity: activeItems[0].minimum }]
      : [],
    discountType: 'fixed',
    discountValue: 0,
    discountReason: '',
    extraCharge: 0,
    dueDate: shiftDay(
      dayKey(),
      Math.max(1, Math.ceil((activeItems[0]?.turnaround ?? 48) / 24)),
    ),
    mode: 'Pickup & delivery',
    address: activeCustomers[0]?.address ?? '',
    notes: '',
    bagCount: 1,
  }))
  const [error, setError] = useState('')
  const bill = priceOrder(draft, admin.state.catalogue)
  const suggested = (lines: NewOrderInput['lines']) =>
    shiftDay(
      dayKey(),
      Math.max(
        1,
        ...lines.map((line) =>
          Math.ceil(
            (admin.state.catalogue.find((row) => row.id === line.itemId)
              ?.turnaround ?? 24) / 24,
          ),
        ),
      ),
    )
  function update<K extends keyof NewOrderInput>(
    key: K,
    value: NewOrderInput[K],
  ) {
    setDraft((previous) => ({ ...previous, [key]: value }))
    setError('')
  }
  function setLines(lines: NewOrderInput['lines']) {
    setDraft((previous) => ({
      ...previous,
      lines,
      dueDate:
        previous.dueDate < suggested(lines)
          ? suggested(lines)
          : previous.dueDate,
    }))
    setError('')
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    const result = admin.operate({ type: 'createOrder', id, input: draft })
    if (result.error) {
      setError(result.error)
      return
    }
    navigate(`/orders/${result.id}`)
  }
  return (
    <>
      <Link to="/orders" className="admin-back-link">
        Back to orders
      </Link>
      <PageHeading
        eyebrow="A FRESH START, CAREFULLY RECORDED"
        title="Create an order."
        description="Choose the care, confirm the quantities and save a clear price snapshot."
      />
      <form onSubmit={submit} className="ops-create-grid">
        <div>
          <Panel
            title="Customer & branch"
            description="Customer contact details are captured with the order."
          >
            <div className="ops-form-panel admin-form-grid">
              <Field label="Customer">
                <select
                  required
                  value={draft.customerId}
                  onChange={(event) => {
                    const customer = admin.state.customers.find(
                      (row) => row.id === event.target.value,
                    )
                    setDraft((previous) => ({
                      ...previous,
                      customerId: event.target.value,
                      address: customer?.address ?? '',
                    }))
                  }}
                >
                  <option value="">Choose a customer</option>
                  {activeCustomers.map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.name} · {customer.phone}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Processing branch">
                <select
                  required
                  value={draft.branchId}
                  onChange={(event) => update('branchId', event.target.value)}
                >
                  <option value="">Choose a branch</option>
                  {admin.state.branches
                    .filter((row) => row.status === 'Active')
                    .map((branch) => (
                      <option key={branch.id} value={branch.id}>
                        {branch.name} · {branch.city}
                      </option>
                    ))}
                </select>
              </Field>
              <Field label="Handover mode">
                <select
                  value={draft.mode}
                  onChange={(event) =>
                    update('mode', event.target.value as NewOrderInput['mode'])
                  }
                >
                  <option>Pickup &amp; delivery</option>
                  <option>Branch drop-off</option>
                </select>
              </Field>
              <Field label="Number of bags">
                <input
                  type="number"
                  required
                  min={1}
                  max={20}
                  step={1}
                  value={draft.bagCount}
                  onChange={(event) =>
                    update('bagCount', Number(event.target.value))
                  }
                />
              </Field>
              <div className="admin-full-field">
                <Field
                  label={
                    draft.mode === 'Pickup & delivery'
                      ? 'Pickup / delivery address'
                      : 'Customer address (for invoice)'
                  }
                >
                  <textarea
                    required
                    minLength={8}
                    maxLength={300}
                    rows={2}
                    value={draft.address}
                    onChange={(event) => update('address', event.target.value)}
                  />
                </Field>
              </div>
            </div>
          </Panel>
          <Panel
            title="Services & garment items"
            description="Kg in 0.1 increments; whole counts for piece/item services."
            action={<Badge>{draft.lines.length} lines</Badge>}
          >
            <div className="ops-service-lines">
              {draft.lines.map((line, index) => {
                const item = activeItems.find((row) => row.id === line.itemId)
                return (
                  <div className="ops-service-line" key={index}>
                    <Field label={`Service ${index + 1}`}>
                      <select
                        required
                        value={line.itemId}
                        onChange={(event) => {
                          const next = activeItems.find(
                            (row) => row.id === event.target.value,
                          )
                          setLines(
                            draft.lines.map((row, position) =>
                              position === index
                                ? {
                                    itemId: event.target.value,
                                    quantity: next?.minimum ?? 1,
                                  }
                                : row,
                            ),
                          )
                        }}
                      >
                        <option value="">Choose service</option>
                        {activeItems.map((row) => (
                          <option
                            key={row.id}
                            value={row.id}
                            disabled={draft.lines.some(
                              (other, position) =>
                                position !== index && other.itemId === row.id,
                            )}
                          >
                            {row.name} · {money(row.rate)}/{row.unit}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label={`Quantity (${item?.unit ?? 'units'})`}>
                      <input
                        type="number"
                        required
                        min={item?.minimum ?? 1}
                        max={item?.unit === 'kg' ? 1000 : 100}
                        step={item?.unit === 'kg' ? 0.1 : 1}
                        value={line.quantity}
                        onChange={(event) =>
                          setLines(
                            draft.lines.map((row, position) =>
                              position === index
                                ? {
                                    ...row,
                                    quantity: Number(event.target.value),
                                  }
                                : row,
                            ),
                          )
                        }
                      />
                    </Field>
                    <div className="ops-line-total">
                      <small>Line total</small>
                      <strong>{money(bill.lines[index]?.amount ?? 0)}</strong>
                    </div>
                    <button
                      type="button"
                      className="admin-icon-button"
                      aria-label={`Remove service ${index + 1}`}
                      disabled={draft.lines.length === 1}
                      onClick={() =>
                        setLines(
                          draft.lines.filter(
                            (_, position) => position !== index,
                          ),
                        )
                      }
                    >
                      <Icon name="close" size={18} />
                    </button>
                  </div>
                )
              })}
              <Button
                variant="secondary"
                disabled={
                  draft.lines.length >= activeItems.length ||
                  draft.lines.length >= 20
                }
                onClick={() => {
                  const next = activeItems.find(
                    (item) =>
                      !draft.lines.some((line) => line.itemId === item.id),
                  )
                  if (next)
                    setLines([
                      ...draft.lines,
                      { itemId: next.id, quantity: next.minimum },
                    ])
                }}
              >
                <Icon name="plus" size={17} />
                Add another service
              </Button>
            </div>
          </Panel>
          <Panel title="Schedule & finishing touches">
            <div className="ops-form-panel admin-form-grid">
              <Field label="Ready / due date (IST)">
                <input
                  type="date"
                  required
                  min={suggested(draft.lines)}
                  max={shiftDay(dayKey(), 30)}
                  value={draft.dueDate}
                  onChange={(event) => update('dueDate', event.target.value)}
                />
              </Field>
              <div className="ops-schedule-note">
                <Icon name="clock" size={18} />
                <p>
                  Earliest suggested date: {suggested(draft.lines)}. Based on
                  the longest catalogue turnaround.
                </p>
              </div>
              <div className="admin-full-field">
                <Field label="Internal care notes (optional)">
                  <textarea
                    rows={3}
                    maxLength={1000}
                    value={draft.notes}
                    onChange={(event) => update('notes', event.target.value)}
                  />
                </Field>
              </div>
            </div>
          </Panel>
        </div>
        <aside className="ops-order-summary">
          <Panel
            title="A clear price, from the start."
            description="INR · Demo quotation"
          >
            <div className="ops-form-panel">
              <div className="ops-summary-lines">
                {bill.lines.map((line, index) => (
                  <div key={index}>
                    <span>
                      {line.name}
                      <small>
                        {line.quantity} {line.unit} × {money(line.rate)}
                      </small>
                    </span>
                    <strong>{money(line.amount)}</strong>
                  </div>
                ))}
              </div>
              <div className="admin-form-grid">
                <Field label="Discount type">
                  <select
                    value={draft.discountType}
                    onChange={(event) =>
                      update(
                        'discountType',
                        event.target.value as NewOrderInput['discountType'],
                      )
                    }
                  >
                    <option value="fixed">Fixed INR</option>
                    <option value="percent">Percentage</option>
                  </select>
                </Field>
                <Field label="Discount value">
                  <input
                    type="number"
                    min={0}
                    max={draft.discountType === 'percent' ? 100 : bill.subtotal}
                    step="0.01"
                    required
                    value={draft.discountValue}
                    onChange={(event) =>
                      update('discountValue', Number(event.target.value))
                    }
                  />
                </Field>
              </div>
              {draft.discountValue > 0 && (
                <Field label="Discount reason">
                  <input
                    required
                    minLength={3}
                    maxLength={150}
                    value={draft.discountReason}
                    onChange={(event) =>
                      update('discountReason', event.target.value)
                    }
                  />
                </Field>
              )}
              <Field label="Additional care / handling charge (INR)">
                <input
                  type="number"
                  min={0}
                  max={10000}
                  step="0.01"
                  required
                  value={draft.extraCharge}
                  onChange={(event) =>
                    update('extraCharge', Number(event.target.value))
                  }
                />
              </Field>
              <dl className="ops-totals">
                <div>
                  <dt>Service subtotal</dt>
                  <dd>{money(bill.subtotal)}</dd>
                </div>
                <div>
                  <dt>Discount</dt>
                  <dd>−{money(bill.discount)}</dd>
                </div>
                <div>
                  <dt>Additional charges</dt>
                  <dd>{money(draft.extraCharge)}</dd>
                </div>
                <div className="ops-grand-total">
                  <dt>Total</dt>
                  <dd>{money(bill.total)}</dd>
                </div>
              </dl>
              <p className="ops-small-note">
                Taxes are not configured. An invoice starts as a draft. Record
                payments and issue the demo invoice after saving.
              </p>
              {error && (
                <p className="admin-form-error" role="alert">
                  {error}
                </p>
              )}
              <Button type="submit" className="ops-full-button">
                Create demo order
              </Button>
              <Link to="/orders" className="admin-text-button">
                Discard and return
              </Link>
            </div>
          </Panel>
        </aside>
      </form>
    </>
  )
}
