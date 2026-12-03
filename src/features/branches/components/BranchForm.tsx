import { useState, type FormEvent } from 'react'
import type { AdminBranch } from '@/types/admin'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/admin/Primitives'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { dayKey, makeId } from '@/utils/date'
export function BranchForm({
  initial,
  onClose,
}: {
  initial: AdminBranch | null
  onClose: () => void
}) {
  const admin = useAdmin()
  const [draft, setDraft] = useState<AdminBranch>(() =>
    initial
      ? { ...initial }
      : {
          id: makeId('BR'),
          code: '',
          name: '',
          city: '',
          address: '',
          manager: '',
          phone: '',
          email: '',
          ownership: 'Company owned',
          franchiseOwner: '',
          royalty: 8,
          gst: '',
          openedOn: dayKey(),
          status: 'Active',
        },
  )
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  function update<K extends keyof AdminBranch>(key: K, value: AdminBranch[K]) {
    setDraft((previous) => ({ ...previous, [key]: value }))
    setError('')
    setConfirming(false)
  }
  function submit(event: FormEvent) {
    event.preventDefault()
    if (
      initial?.status === 'Active' &&
      draft.status !== 'Active' &&
      !confirming
    ) {
      setConfirming(true)
      return
    }
    save()
  }
  function save() {
    const value = {
      ...draft,
      code: draft.code.trim().toUpperCase(),
      name: draft.name.trim(),
      city: draft.city.trim(),
      address: draft.address.trim(),
      manager: draft.manager.trim(),
      email: draft.email.trim().toLowerCase(),
      franchiseOwner:
        draft.ownership === 'Franchise' ? draft.franchiseOwner.trim() : '',
      royalty: draft.ownership === 'Franchise' ? draft.royalty : 0,
      gst: draft.gst.trim().toUpperCase(),
    }
    if (
      [value.name, value.city, value.manager].some((text) => text.length < 2) ||
      value.address.length < 10
    ) {
      setError('Enter complete branch, city, manager and address details.')
      return
    }
    if (value.ownership === 'Franchise' && value.franchiseOwner.length < 2) {
      setError('Enter the franchise owner or legal entity name.')
      return
    }
    if (value.gst && !/^\d{2}[A-Z0-9]{13}$/.test(value.gst)) {
      setError(
        'GSTIN should contain 15 characters, starting with a two-digit state code.',
      )
      return
    }
    const problem = admin.saveBranch(value)
    if (problem) {
      setError(problem)
      return
    }
    if (!initial) admin.setBranchId('all')
    onClose()
  }
  return (
    <Dialog
      title={initial ? 'Edit branch' : 'Add branch'}
      onClose={onClose}
      className="admin-dialog admin-dialog-wide"
    >
      <form className="admin-dialog-body" onSubmit={submit}>
        <div className="admin-form-grid">
          <Field label="Branch name">
            <input
              autoFocus
              required
              minLength={2}
              maxLength={70}
              value={draft.name}
              onChange={(event) => update('name', event.target.value)}
              placeholder="e.g. HSR Layout"
            />
          </Field>
          <Field label="Branch code">
            <input
              required
              pattern="[A-Z0-9-]{3,16}"
              title="3–16 uppercase letters, numbers or hyphens"
              maxLength={16}
              value={draft.code}
              onChange={(event) =>
                update('code', event.target.value.toUpperCase())
              }
              placeholder="BLR-HSR"
            />
          </Field>
          <Field label="City">
            <input
              required
              minLength={2}
              maxLength={50}
              value={draft.city}
              onChange={(event) => update('city', event.target.value)}
            />
          </Field>
          <Field label="Ownership">
            <select
              value={draft.ownership}
              onChange={(event) =>
                update(
                  'ownership',
                  event.target.value as AdminBranch['ownership'],
                )
              }
            >
              <option>Company owned</option>
              <option>Franchise</option>
            </select>
          </Field>
          <Field label="Branch manager">
            <input
              required
              minLength={2}
              maxLength={60}
              value={draft.manager}
              onChange={(event) => update('manager', event.target.value)}
            />
          </Field>
          <Field label="Mobile number">
            <input
              type="tel"
              inputMode="numeric"
              required
              pattern="[6-9][0-9]{9}"
              title="A 10-digit Indian mobile number"
              maxLength={10}
              value={draft.phone}
              onChange={(event) =>
                update('phone', event.target.value.replace(/\D/g, ''))
              }
            />
          </Field>
          <Field label="Branch email">
            <input
              type="email"
              required
              maxLength={100}
              value={draft.email}
              onChange={(event) => update('email', event.target.value)}
            />
          </Field>
          <Field label="Status">
            <select
              value={draft.status}
              onChange={(event) =>
                update('status', event.target.value as AdminBranch['status'])
              }
            >
              <option>Active</option>
              <option>Paused</option>
            </select>
          </Field>
          <Field label="Opened on">
            <input
              type="date"
              required
              max={dayKey()}
              value={draft.openedOn}
              onChange={(event) => update('openedOn', event.target.value)}
            />
          </Field>
          <Field label="GSTIN (optional)">
            <input
              maxLength={15}
              value={draft.gst}
              onChange={(event) =>
                update('gst', event.target.value.toUpperCase())
              }
            />
          </Field>
          {draft.ownership === 'Franchise' && (
            <>
              <Field label="Franchise owner / legal entity">
                <input
                  required
                  minLength={2}
                  maxLength={100}
                  value={draft.franchiseOwner}
                  onChange={(event) =>
                    update('franchiseOwner', event.target.value)
                  }
                />
              </Field>
              <Field label="Royalty percentage">
                <input
                  type="number"
                  required
                  min={0}
                  max={100}
                  step="0.1"
                  value={draft.royalty}
                  onChange={(event) =>
                    update('royalty', Number(event.target.value))
                  }
                />
              </Field>
            </>
          )}
          <div className="admin-full-field">
            <Field label="Full branch address">
              <textarea
                required
                minLength={10}
                maxLength={300}
                rows={3}
                value={draft.address}
                onChange={(event) => update('address', event.target.value)}
              />
            </Field>
          </div>
        </div>
        {error && (
          <p className="admin-form-error" role="alert">
            {error}
          </p>
        )}
        {confirming && (
          <p className="admin-callout" role="alert">
            Deactivate this branch? New orders will no longer be able to use it.
            Existing records and history remain available. Confirm below to
            save.
          </p>
        )}
        <div className="admin-form-actions">
          <Button
            variant="secondary"
            onClick={() => (confirming ? setConfirming(false) : onClose())}
          >
            {confirming ? 'Keep editing' : 'Cancel'}
          </Button>
          <Button
            type="submit"
            className={confirming ? 'admin-danger-button' : undefined}
          >
            {confirming
              ? 'Deactivate and save'
              : initial
                ? 'Save branch changes'
                : 'Add branch'}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
