import { useState, type FormEvent } from 'react'
import type { AdminBranch } from '@/types/admin'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { Field } from '@/components/admin/Primitives'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { dayKey } from '@/utils/date'
import { BranchLocationPicker } from './BranchLocationPicker'
import '../styles/branch-forms.css'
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
      ? {
          ...initial,
          opensAt: initial.opensAt ?? '09:00',
          closesAt: initial.closesAt ?? '21:00',
          serviceRadiusKm: initial.serviceRadiusKm ?? 5,
        }
      : {
          id: '',
          cityState: '', area: '', opensAt: '09:00', closesAt: '21:00',
          latitude: undefined,
          longitude: undefined,
          serviceRadiusKm: 5,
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
  const [saving, setSaving] = useState(false)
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
    void save()
  }
  async function save() {
    if (saving) return
    const value = {
      ...draft,
      code: draft.code.trim().toUpperCase(),
      name: draft.name.trim(),
      city: draft.city.trim(),
      cityState: draft.cityState?.trim() ?? '',
      latitude: Number(draft.latitude),
      longitude: Number(draft.longitude),
      serviceRadiusKm: Number(draft.serviceRadiusKm ?? 5),
      address: draft.address.trim(),
      manager: draft.manager.trim(),
      email: draft.email.trim().toLowerCase(),
      franchiseOwner:
        draft.ownership === 'Franchise' ? draft.franchiseOwner.trim() : '',
      royalty: draft.ownership === 'Franchise' ? draft.royalty : 0,
    }
    if (
      [value.name, value.city, value.cityState].some((text) => text.length < 2) ||
      value.address.length < 10
    ) {
      setError('Enter complete branch, city, state and address details.')
      return
    }
    if (value.ownership === 'Franchise' && value.franchiseOwner.length < 2) {
      setError('Enter the franchise owner or legal entity name.')
      return
    }
    if (
      !Number.isFinite(value.latitude) ||
      value.latitude < -90 ||
      value.latitude > 90 ||
      !Number.isFinite(value.longitude) ||
      value.longitude < -180 ||
      value.longitude > 180
    ) {
      setError('Choose the branch position on the map before saving.')
      return
    }
    if (
      !Number.isInteger(value.serviceRadiusKm) ||
      value.serviceRadiusKm < 1 ||
      value.serviceRadiusKm > 50
    ) {
      setError('Choose a service radius between 1 and 50 km.')
      return
    }
    if (!value.opensAt || !value.closesAt || value.closesAt <= value.opensAt) {
      setError('Closing time must be later than opening time.')
      return
    }
    setSaving(true)
    const problem = await admin.saveBranch(value)
    setSaving(false)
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
      onClose={() => { if (!saving) onClose() }}
      className="admin-dialog branch-compact-dialog"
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
          {initial && <Field label="Branch code"><input readOnly value={draft.code} /></Field>}
          <Field label="City"><input required minLength={2} maxLength={80} autoComplete="address-level2" value={draft.city} onChange={event => update('city', event.target.value)} /></Field>
          <Field label="State"><input required minLength={2} maxLength={80} autoComplete="address-level1" value={draft.cityState ?? ''} onChange={event => update('cityState', event.target.value)} /></Field>
          <Field label="Area"><input required minLength={2} maxLength={80} value={draft.area ?? ''} onChange={event => update('area', event.target.value)} /></Field>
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
          <Field label="Opening time"><input required type="time" step={60} value={draft.opensAt ?? ''} onChange={event => update('opensAt', event.target.value)} /></Field>
          <Field label="Closing time"><input required type="time" step={60} min={draft.opensAt} value={draft.closesAt ?? ''} onChange={event => update('closesAt', event.target.value)} /></Field>
          <div className="admin-full-field">
            <BranchLocationPicker
              latitude={draft.latitude}
              longitude={draft.longitude}
              address={draft.address}
              serviceRadiusKm={draft.serviceRadiusKm ?? 5}
              onCoordinatesChange={(latitude, longitude) => {
                setDraft((previous) => ({ ...previous, latitude, longitude }))
                setError('')
                setConfirming(false)
              }}
              onAddressChange={(address) => update('address', address)}
              onServiceRadiusChange={(serviceRadiusKm) =>
                update('serviceRadiusKm', serviceRadiusKm)
              }
            />
          </div>
          <div className="admin-full-field">
            <Field label="Full branch address">
              <textarea
                required
                minLength={10}
                maxLength={300}
                rows={2}
                value={draft.address}
                onChange={(event) => update('address', event.target.value)}
              />
            </Field>
          </div>
        </div>
        {!initial && <small>Branch code is generated on save. Cash at store and delivery are enabled; managers appear after CRM assignment.</small>}
        {initial && <small>Assigned managers: {initial.manager || 'Unassigned'}</small>}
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
            disabled={saving}
            onClick={() => (confirming ? setConfirming(false) : onClose())}
          >
            {confirming ? 'Keep editing' : 'Cancel'}
          </Button>
          <Button
            disabled={saving}
            type="submit"
            className={confirming ? 'admin-danger-button' : undefined}
          >
            {saving ? 'Saving…' : confirming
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
