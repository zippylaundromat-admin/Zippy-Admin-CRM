import { useState, type FormEvent } from 'react'
import type { AdminCustomer } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/admin/Primitives'
import { dayKey, makeId } from '@/utils/date'
export function CustomerForm({
  initial,
  onClose,
}: {
  initial: AdminCustomer | null
  onClose: () => void
}) {
  const admin = useAdmin()
  const [draft, setDraft] = useState<AdminCustomer>(() =>
    initial
      ? { ...initial }
      : {
          id: makeId('CU'),
          name: '',
          email: '',
          phone: '',
          branchId:
            admin.branchId === 'all'
              ? admin.state.branches[0]!.id
              : admin.branchId,
          address: '',
          segment: 'Regular',
          status: 'Active',
          joinedOn: dayKey(),
          notes: '',
          wallet: 0,
        },
  )
  const [error, setError] = useState('')
  function update<K extends keyof AdminCustomer>(
    key: K,
    value: AdminCustomer[K],
  ) {
    setDraft((previous) => ({ ...previous, [key]: value }))
    setError('')
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    if (draft.name.trim().length < 2 || draft.address.trim().length < 8) {
      setError('Enter a full name and complete customer address.')
      return
    }
    const problem = admin.saveCustomer({
      ...draft,
      name: draft.name.trim(),
      email: draft.email.trim().toLowerCase(),
      address: draft.address.trim(),
      notes: draft.notes.trim(),
    })
    if (problem) {
      setError(problem)
      return
    }
    onClose()
  }
  return (
    <Dialog
      title={initial ? 'Edit customer' : 'Make a new connection.'}
      onClose={onClose}
      className="admin-dialog admin-dialog-wide"
    >
      <form className="admin-dialog-body" onSubmit={submit}>
        <p className="admin-form-intro">
          A thoughtful customer record makes every interaction easier.
        </p>
        <div className="admin-form-grid">
          <Field label="Full name">
            <input
              autoFocus
              required
              minLength={2}
              maxLength={80}
              value={draft.name}
              onChange={(event) => update('name', event.target.value)}
            />
          </Field>
          <Field label="Mobile number">
            <input
              type="tel"
              inputMode="numeric"
              pattern="[6-9][0-9]{9}"
              title="A 10-digit Indian mobile number"
              required
              maxLength={10}
              value={draft.phone}
              onChange={(event) =>
                update('phone', event.target.value.replace(/\D/g, ''))
              }
            />
          </Field>
          <Field label="Email address">
            <input
              type="email"
              required
              maxLength={100}
              value={draft.email}
              onChange={(event) => update('email', event.target.value)}
            />
          </Field>
          <Field label="Home branch">
            <select
              value={draft.branchId}
              onChange={(event) => update('branchId', event.target.value)}
            >
              {admin.state.branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                  {branch.status === 'Paused' ? ' · Paused' : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Customer segment">
            <select
              value={draft.segment}
              onChange={(event) =>
                update(
                  'segment',
                  event.target.value as AdminCustomer['segment'],
                )
              }
            >
              <option>Regular</option>
              <option>VIP</option>
              <option>Corporate</option>
            </select>
          </Field>
          <Field label="Account status">
            <select
              value={draft.status}
              onChange={(event) =>
                update('status', event.target.value as AdminCustomer['status'])
              }
            >
              <option>Active</option>
              <option>Inactive</option>
            </select>
          </Field>
          <div className="admin-full-field">
            <Field label="Address">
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
          <div className="admin-full-field">
            <Field label="Care preferences / internal notes (optional)">
              <textarea
                maxLength={1000}
                rows={3}
                value={draft.notes}
                onChange={(event) => update('notes', event.target.value)}
                placeholder="Special care preferences, contact instructions…"
              />
            </Field>
          </div>
        </div>
        {error && (
          <p role="alert" className="admin-form-error">
            {error}
          </p>
        )}
        <p className="admin-callout">
          This adds a demo record only. No invitation, SMS or email is sent.
        </p>
        <div className="admin-form-actions">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">
            {initial ? 'Save customer changes' : 'Add demo customer'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
