import { AdminSkeleton } from '@/components/admin/Primitives'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { getSupabaseClient } from '@/lib/supabase/client'
import type { StaffRecord } from '../data/staffRepository'

function accessError(problem: unknown, fallback: string) {
  if (problem && typeof problem === 'object') {
    const detail = problem as { code?: string; message?: string; details?: string; hint?: string }
    const parts = [detail.code, detail.message, detail.details, detail.hint].filter(Boolean)
    if (parts.length) return parts.join(' · ')
  }
  return problem instanceof Error ? problem.message : fallback
}

export function RiderCrmOrderAccessDialog({ record, branch, onClose, onSaved }: {
  record: StaffRecord
  branch: string
  onClose: () => void
  onSaved: () => void
}) {
  const pending = useRef(false)
  const [enabled, setEnabled] = useState(false)
  const [version, setVersion] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let current = true
    async function load() {
      try {
        const { data, error: problem } = await getSupabaseClient().rpc('admin_rider_crm_order_access', {
          p_assignment_id: record.id,
        })
        if (!current) return
        if (problem) throw problem
        setEnabled(data?.enabled === true)
        setVersion(typeof data?.updated_at === 'string' ? data.updated_at : '')
      } catch (problem) {
        if (current) setError(accessError(problem, 'Unable to load rider order access.'))
      } finally {
        if (current) setLoading(false)
      }
    }
    void load()
    return () => { current = false }
  }, [record.id])

  async function save(event: FormEvent) {
    event.preventDefault()
    if (pending.current || !version) return
    pending.current = true
    setSaving(true)
    setError('')
    try {
      const { error: problem } = await getSupabaseClient().rpc('set_rider_crm_order_access', {
        p_assignment_id: record.id,
        p_enabled: enabled,
        p_expected_updated_at: version,
      })
      if (problem) throw problem
      onSaved()
      onClose()
    } catch (problem) {
      setError(accessError(problem, 'Unable to save rider order access.'))
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  return <Dialog title="CRM Order Access" onClose={() => { if (!pending.current) onClose() }}>
    <form className="admin-dialog-body" onSubmit={event => void save(event)}>
      <p><strong>Rider:</strong> {record.name}</p>
      <p><strong>Branch:</strong> {branch}</p>
      <label className="staff-order-access-toggle">
        <span>Order access</span>
        <select aria-label="CRM Order Access" value={enabled ? 'enabled' : 'disabled'}
          disabled={loading || saving || !version} onChange={event => setEnabled(event.target.value === 'enabled')}>
          <option value="disabled">Disabled</option>
          <option value="enabled">Enabled</option>
        </select>
      </label>
      {loading && <AdminSkeleton variant="table" />}
      {error && <p className="admin-form-error" role="alert">{error}</p>}
      <div className="admin-form-actions">
        <Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={loading || saving || !version}>{saving ? 'Saving…' : 'Save'}</Button>
      </div>
    </form>
  </Dialog>
}
