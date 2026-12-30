import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useManagement } from '@/features/management/context/ManagementContext'
import { useStaffAccounts } from '@/features/staff-accounts/context/StaffAccountsContext'
import { useServiceDesk } from '@/features/service-desk/context/ServiceDeskContext'
import { Dialog } from './AdminDialog'
import { Field } from './Primitives'
import { Button } from '@/components/ui/Button'
import { useOptionalServices } from '@/features/catalogue/context/ServicesProvider'

export function RecordActions({
  kind,
  id,
  detail = false,
}: {
  kind: 'branch' | 'product'
  id: string
  detail?: boolean
}) {
  const admin = useAdmin(),
    management = useManagement(),
    accounts = useStaffAccounts(),
    desk = useServiceDesk(),
    navigate = useNavigate()
  const [action, setAction] = useState<'status' | 'delete' | null>(null)
  const services = useOptionalServices()
  const serviceLocked = kind === 'product' && (!services?.permissions.canManage || services.saving)
  const [code, setCode] = useState(''),
    [error, setError] = useState('')
  const record =
    kind === 'branch'
      ? admin.state.branches.find((row) => row.id === id)
      : admin.state.catalogue.find((row) => row.id === id)
  if (!record) return null
  const active = record.status === 'Active'
  const recordLabel = kind === 'product' ? 'service' : 'branch'
  const verb = active ? 'Deactivate' : 'Activate'
  const extraLinks =
    kind === 'branch' &&
    (Object.values(management.state.records).some((rows) =>
      rows.some((row) => row['branchId'] === id),
    ) ||
      management.state.statements.some((row) => row.branchId === id) ||
      management.state.payroll.some((row) => row.branchId === id) ||
      management.state.movements.some((row) => row.branchId === id) ||
      management.state.redemptions.some((row) => row.branchId === id) ||
      accounts.accounts.some((row) => row.branchIds.includes(id)) ||
      desk.records.some((row) => row.branchId === id))
  const hasLinks =
    kind === 'product'
      ? admin.state.orders.some(
          (row) =>
            row.itemId === id || row.lines.some((line) => line.itemId === id),
        )
      : extraLinks ||
        [
          admin.state.orders,
          admin.state.customers,
          admin.state.payments,
          admin.state.refunds,
          admin.state.ledger,
          admin.state.agents,
          admin.state.deliveries,
        ].some((rows) => rows.some((row) => row.branchId === id))
  const blocked = active
    ? `Deactivate this ${recordLabel} before deleting it.`
    : hasLinks
      ? `Linked records exist. Keep this ${recordLabel} inactive to preserve its history.`
      : ''
  function open(next: 'status' | 'delete') {
    setCode('')
    setError('')
    setAction(next)
  }
  async function confirm() {
    if (!record) return
    if (kind === 'product') {
      if (!services || serviceLocked) return
      if (action === 'delete' && (blocked || code.trim() !== record.code)) {
        setError(blocked || 'Enter the exact record code to confirm.')
        return
      }
      if (action === 'delete') {
        const result = await services.remove(id)
        if (result.error) { setError(result.error); return }
        setAction(null)
        admin.notify(result.imageCleanupWarning ?? 'Service deleted from Supabase.')
        if (detail) navigate('/catalogue', { replace: true })
        return
      }
      const problem = await services.save({ ...admin.state.catalogue.find(row => row.id === id)!, status: active ? 'Inactive' : 'Active' })
      if (problem) { setError(problem); return }
      admin.notify('Service availability saved to Supabase.')
      setAction(null)
      return
    }
    if (action === 'delete') {
      if (blocked) {
        setError(blocked)
        return
      }
      if (code.trim() !== record.code) {
        setError('Enter the exact record code to confirm.')
        return
      }
      const problem = await admin.removeRecord(kind, id)
      if (problem) {
        setError(problem)
        return
      }
      setAction(null)
      if (detail)
        navigate(kind === 'branch' ? '/branches' : '/catalogue', {
          replace: true,
        })
      return
    }
    const problem =
      kind === 'branch'
        ? await admin.saveBranch({
            ...admin.state.branches.find((row) => row.id === id)!,
            status: active ? 'Paused' : 'Active',
          })
        : admin.saveItem({
            ...admin.state.catalogue.find((row) => row.id === id)!,
            status: active ? 'Inactive' : 'Active',
          })
    if (problem) {
      setError(problem)
      return
    }
    setAction(null)
  }
  return (
    <>
      <div className="admin-record-actions">
        <button
          type="button"
          className="admin-text-button"
          onClick={() => open('status')}
          disabled={serviceLocked}
          aria-label={`${verb} ${record.name}`}
        >
          {verb}
        </button>
        <button
          type="button"
          className="admin-text-button admin-danger-text"
          onClick={() => open('delete')}
          disabled={serviceLocked}
          aria-label={`Delete ${record.name}`}
        >
          Delete
        </button>
      </div>
      {action && (
        <Dialog
          title={`${action === 'delete' ? 'Delete' : verb} ${record.name}?`}
          onClose={() => setAction(null)}
        >
          <form
            className="admin-dialog-body"
            onSubmit={(event) => {
              event.preventDefault()
              void confirm()
            }}
          >
            <p>
              {action === 'delete'
                ? kind === 'product' ? 'Deletion permanently removes this service from Supabase. Referenced services cannot be deleted.' : 'Deletion permanently removes this branch from Supabase. Linked records prevent deletion.'
                : active
                  ? `This ${recordLabel} will no longer be available for new orders. Existing orders and records remain available.`
                  : `This ${recordLabel} will be available for new orders again.`}
            </p>
            {action === 'delete' &&
              (blocked ? (
                <p className="admin-callout" role="status">
                  {blocked}
                </p>
              ) : (
                <Field label={`Type ${record.code} to confirm deletion`}>
                  <input
                    autoFocus
                    required
                    autoComplete="off"
                    spellCheck={false}
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                  />
                </Field>
              ))}
            {error && (
              <p className="admin-form-error" role="alert">
                {error}
              </p>
            )}
            <div className="admin-form-actions">
              <Button variant="secondary" onClick={() => setAction(null)}>
                Cancel
              </Button>
              <Button
                className={
                  action === 'delete' || active
                    ? 'admin-danger-button'
                    : undefined
                }
                type="submit"
                disabled={
                  serviceLocked || (action === 'delete' &&
                  (!!blocked || code.trim() !== record.code))
                }
              >
                {action === 'delete' ? 'Delete permanently' : verb}
              </Button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  )
}
