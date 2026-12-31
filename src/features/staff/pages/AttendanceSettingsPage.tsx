import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { AdminSkeleton, Badge, Field, PageHeading, Panel } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { registerAdminRefresh } from '@/features/admin/context/adminRefreshRegistry'
import {
  loadAttendanceSettings,
  saveAttendanceSettings,
  type AttendanceBranch,
  type AttendanceRider,
} from '../data/attendanceSettingsRepository'
import './attendance-settings.css'

type Mode = 'anywhere' | 'branch-range'
type BranchDraft = { id: string; name: string; city: string | null; radius: string; unit: 'm' | 'km' }
type RiderDraft = { id: string; name: string; branch: string; hours: string }

function branchDrafts(branches: AttendanceBranch[], policy: Record<string, unknown>): BranchDraft[] {
  const radii = (policy['branch_radius_m'] ?? {}) as Record<string, number | string>
  const fallback = Number(policy['geofence_radius_m'] ?? 200)
  return branches.map(branch => {
    const meters = Number(radii[branch.id] ?? fallback)
    const unit = meters >= 1000 ? 'km' : 'm'
    return {
      id: branch.id, name: branch.name, city: branch.city,
      radius: String(unit === 'km' ? meters / 1000 : meters), unit,
    }
  })
}

function riderDrafts(riders: AttendanceRider[], policy: Record<string, unknown>): RiderDraft[] {
  const hours = (policy['rider_working_hours'] ?? {}) as Record<string, number | string>
  const fallback = String(policy['max_shift_hours'] ?? 12)
  const unique = new Map<string, RiderDraft>()
  for (const rider of riders) {
    const current = unique.get(rider.id)
    if (current) {
      const branches = new Set([...current.branch.split(', '), rider.branch])
      current.branch = [...branches].join(', ')
    } else {
      unique.set(rider.id, { id: rider.id, name: rider.name, branch: rider.branch, hours: String(hours[rider.id] ?? fallback) })
    }
  }
  return [...unique.values()].sort((left, right) => left.name.localeCompare(right.name))
}

export function AttendanceSettingsPage() {
  const admin = useAdmin()
  const [attendanceMode, setAttendanceMode] = useState<Mode>('branch-range')
  const [branches, setBranches] = useState<BranchDraft[]>([])
  const [riders, setRiders] = useState<RiderDraft[]>([])
  const [savedRiderHours, setSavedRiderHours] = useState<Record<string, number | string>>({})
  const [autoPunchOut, setAutoPunchOut] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState<{ message: string; type: 'success' | 'error' } | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    setNotice(null)
    try {
      const result = await loadAttendanceSettings(admin.state.branches, admin.branchId)
      const policy = result.settings ?? {}
      const configuredHours = (policy['rider_working_hours'] ?? {}) as Record<string, number | string>
      const activeRiderIds = new Set(result.activeRiderIds)
      setSavedRiderHours(Object.fromEntries(Object.entries(configuredHours).filter(([id]) => activeRiderIds.has(id))))
      setAttendanceMode(policy['location_mode'] === 'anywhere' ? 'anywhere' : 'branch-range')
      setBranches(branchDrafts(result.branches ?? [], policy))
      setRiders(riderDrafts(result.riders ?? [], policy))
      setAutoPunchOut(policy['auto_punch_out'] === true || policy['auto_punch_out'] === 'true')
      return true
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to load attendance settings.')
      return false
    } finally {
      setLoading(false)
    }
  }, [admin.branchId, admin.state.branches])

  useEffect(() => {
    const unregister = registerAdminRefresh(load)
    if (!admin.branchesLoading) void load()
    return unregister
  }, [admin.branchesLoading, load])

  async function submit(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    setError('')
    setNotice(null)
    try {
      const saved = await saveAttendanceSettings({
        locationMode: attendanceMode,
        branchRadiusMeters: Object.fromEntries(branches.map(branch => [
          branch.id, Number(branch.radius) * (branch.unit === 'km' ? 1000 : 1),
        ])),
        riderWorkingHours: {
          ...Object.fromEntries(Object.entries(savedRiderHours).map(([id, hours]) => [id, Number(hours)])),
          ...Object.fromEntries(riders.map(rider => [rider.id, Number(rider.hours)])),
        },
        autoPunchOut,
      })
      if (saved.settings?.['location_mode'] !== attendanceMode) {
        throw new Error('Saved GPS restriction did not match the selected setting. Reload and try again.')
      }
      setNotice({ message: 'Attendance settings saved.', type: 'success' })
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'Unable to save attendance settings.'
      setNotice({ message, type: 'error' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="attendance-settings-page">
      <PageHeading
        eyebrow="STAFF MANAGEMENT"
        title="Attendance Settings"
        description="Set where riders can punch in, daily working hours and automatic punch out."
        actions={<Badge tone="blue">Attendance</Badge>}
      />

      <form onSubmit={submit}>
        <Panel className="attendance-settings-panel" title="GPS restriction" description="Control whether rider attendance punches must be near their assigned branch.">
          <div className="attendance-gps-control">
            <div className="attendance-gps-copy">
              <div><strong>GPS restriction</strong><span className={`attendance-gps-state ${attendanceMode === 'branch-range' ? 'is-on' : ''}`}>{attendanceMode === 'branch-range' ? 'ON' : 'OFF'}</span></div>
              <p>{attendanceMode === 'branch-range' ? 'Riders must be within their branch GPS radius to punch in or out.' : 'Riders can punch in/out from anywhere.'}</p>
            </div>
            <label className="attendance-toggle" aria-label="GPS restriction">
              <input type="checkbox" checked={attendanceMode === 'branch-range'} onChange={event => setAttendanceMode(event.target.checked ? 'branch-range' : 'anywhere')} disabled={loading || saving} />
              <span aria-hidden="true" />
            </label>
          </div>
        </Panel>

        {attendanceMode === 'branch-range' && (
          <Panel className="attendance-settings-panel" title="Branch GPS range" description="Set the allowed distance from each branch for attendance punches." action={<Badge tone="neutral">{branches.length} branches</Badge>}>
            {loading ? <AdminSkeleton variant="list" rows={3} /> : branches.length === 0 ? <div className="attendance-settings-state">No branches are available in your settings scope.</div> :
              <div className="attendance-branch-grid">
                {branches.map((branch, index) => (
                  <article className="attendance-branch-card" key={branch.id}>
                    <div className="attendance-card-title">
                      <span className="attendance-card-icon" aria-hidden="true"><Icon name="pin" size={19} /></span>
                      <span><strong>{branch.name}</strong><small>{branch.city || 'Branch'}</small></span>
                    </div>
                    <div className="attendance-radius-fields">
                      <Field label="Allowed radius"><input type="number" min="1" max={branch.unit === 'km' ? '50' : '50000'} step="any" value={branch.radius} onChange={event => setBranches(rows => rows.map((row, rowIndex) => rowIndex === index ? { ...row, radius: event.target.value } : row))} disabled={loading || saving} required /></Field>
                      <Field label="Unit"><select value={branch.unit} onChange={event => setBranches(rows => rows.map((row, rowIndex) => rowIndex === index ? { ...row, unit: event.target.value as 'm' | 'km' } : row))} disabled={loading || saving}><option value="m">Meters</option><option value="km">Kilometers</option></select></Field>
                    </div>
                  </article>
                ))}
              </div>}
          </Panel>
        )}

        <Panel className="attendance-settings-panel" title="Rider working hours" description="Set the expected cumulative daily working hours for each rider." action={<Badge tone="neutral">{riders.length} riders</Badge>}>
          {loading ? <AdminSkeleton variant="list" rows={4} /> : riders.length === 0 ? <div className="attendance-settings-state">No active riders are available in your staff scope.</div> :
            <div className="attendance-rider-list">
              {riders.map((rider, index) => (
                <div className="attendance-rider-row" key={rider.id}>
                  <div className="attendance-rider-person"><span className="attendance-rider-avatar" aria-hidden="true">{rider.name.split(' ').map(part => part[0]).join('')}</span><span><strong>{rider.name}</strong><small>{rider.branch}</small></span></div>
                  <Field label="Daily working hours"><div className="attendance-hours-input"><input type="number" min="1" max="24" step="0.5" value={rider.hours} onChange={event => setRiders(rows => rows.map((row, rowIndex) => rowIndex === index ? { ...row, hours: event.target.value } : row))} disabled={loading || saving} required /><span>hours / day</span></div></Field>
                </div>
              ))}
            </div>}
        </Panel>

        <Panel className="attendance-settings-panel" title="Automatic Punch Out" description="Close an open attendance session on the server when the rider reaches their cumulative daily working hours, even if the Partner App is closed.">
          <label className="attendance-switch-row">
            <span><strong>Enable automatic punch out</strong><small>When enabled, each rider is punched out at the daily hours set above. Their attendance history and CRM availability update immediately.</small></span>
            <input type="checkbox" checked={autoPunchOut} onChange={event => setAutoPunchOut(event.target.checked)} aria-label="Enable automatic punch out after daily working hours" disabled={loading || saving} />
          </label>
        </Panel>

        <div className="attendance-settings-save-row">
          <p>{loading ? '' : 'Settings are enforced by the attendance service.'}</p>
          <Button type="submit" disabled={loading || saving}>{saving ? 'Saving…' : 'Save settings'}</Button>
        </div>
      </form>
      {notice && <div className={`attendance-settings-snackbar is-${notice.type}`} role={notice.type === 'error' ? 'alert' : 'status'}>
        <Icon name={notice.type === 'success' ? 'checkCircle' : 'info'} size={19} />
        <span>{notice.message}</span>
        <button type="button" aria-label="Dismiss notification" onClick={() => setNotice(null)}><Icon name="close" size={16} /></button>
      </div>}
      {!notice && error && <p className="attendance-settings-load-error" role="alert">{error}</p>}
    </div>
  )
}
