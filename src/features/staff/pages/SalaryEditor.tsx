import { useState, type FormEvent } from 'react'
import { Dialog } from '@/components/admin/AdminDialog'
import { Field } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { dayKey, money } from '@/utils/date'
import { paise, rupees, saveSalaryDraft, type SalaryRecord, type SalaryRider } from '../data/salaryRepository'

export function SalaryEditor({ initial, riders, onSaved, onClose }: { initial?: SalaryRecord; riders: SalaryRider[]; onSaved: () => void; onClose: () => void }) {
  const [riderId, setRiderId] = useState(initial?.staff_id ?? riders[0]?.profile_id ?? '')
  const [startDate, setStartDate] = useState(initial?.period_start ?? `${dayKey().slice(0, 7)}-01`)
  const [endDate, setEndDate] = useState(initial?.period_end ?? dayKey())
  const rider = riders.find(item => item.profile_id === riderId)
  const [form, setForm] = useState({
    base: initial ? rupees(initial.base_pay_paise) : rider?.salary ?? 0,
    incentives: initial ? rupees(initial.incentives_paise) : 0,
    bonus: initial ? rupees(initial.attendance_bonus_paise) : 0,
    allowance: initial ? rupees(initial.allowance_paise) : 0,
    pf: initial ? rupees(initial.pf_deduction_paise) : 0,
    deduction: initial ? rupees(initial.manual_deduction_paise) : 0,
  })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const net = form.base + form.incentives + form.bonus + form.allowance - form.pf - form.deduction
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!rider?.branch_id || !rider.profile_id) { setError('Select a rider with a branch.'); return }
    const periodDays = Math.round((Date.parse(`${endDate}T12:00:00Z`) - Date.parse(`${startDate}T12:00:00Z`)) / 86400000) + 1
    if (!startDate || !endDate || !Number.isFinite(periodDays) || periodDays < 1 || periodDays > 366) { setError('Choose a valid salary period of up to 366 days.'); return }
    if (Object.values(form).some(value => !Number.isFinite(value) || value < 0 || value > 1000000) || net <= 0) { setError('Enter valid salary amounts.'); return }
    setSaving(true); setError('')
    try {
      await saveSalaryDraft({ salary_statement_id: initial?.id ?? null, staff_id: rider.profile_id, branch_id: rider.branch_id, period_start: startDate, period_end: endDate,
        base_pay_paise: paise(form.base), incentives_paise: paise(form.incentives), attendance_bonus_paise: paise(form.bonus),
        allowance_paise: paise(form.allowance), pf_deduction_paise: paise(form.pf), manual_deduction_paise: paise(form.deduction),
        expected_updated_at: initial?.updated_at ?? null })
      onSaved()
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Unable to save salary draft.') }
    finally { setSaving(false) }
  }
  return <Dialog title={initial ? 'Edit salary' : 'Create Salary'} onClose={onClose} className="admin-dialog">
    <form className="admin-dialog-body" onSubmit={submit}>
      {!initial && <Field label="Rider"><select required value={riderId} onChange={event => { const next = riders.find(item => item.profile_id === event.target.value); setRiderId(event.target.value); setForm(previous => ({ ...previous, base: next?.salary ?? 0 })) }}><option value="" disabled>Select rider</option>{riders.map(item => <option key={item.profile_id} value={item.profile_id}>{item.name}</option>)}</select></Field>}
      <div className="admin-form-grid staff-salary-date-grid"><Field label="Start Date"><input type="date" required value={startDate} onChange={event => setStartDate(event.target.value)} /></Field><Field label="End Date"><input type="date" required value={endDate} min={startDate} onChange={event => setEndDate(event.target.value)} /></Field></div>
      <div className="staff-salary-modal-rider"><strong>{rider?.name ?? 'Select rider'}</strong><span>{startDate} – {endDate}</span></div>
      <div className="admin-form-grid">
        <Field label="Base salary"><input type="number" min="0" step="0.01" required value={form.base} onChange={event => setForm({ ...form, base: Number(event.target.value) })} /></Field>
        <Field label="Delivery incentives"><input type="number" min="0" step="0.01" required value={form.incentives} onChange={event => setForm({ ...form, incentives: Number(event.target.value) })} /></Field>
        <Field label="Attendance bonus"><input type="number" min="0" step="0.01" required value={form.bonus} onChange={event => setForm({ ...form, bonus: Number(event.target.value) })} /></Field>
        <Field label="Allowances"><input type="number" min="0" step="0.01" required value={form.allowance} onChange={event => setForm({ ...form, allowance: Number(event.target.value) })} /></Field>
        <Field label="PF deduction"><input type="number" min="0" step="0.01" required value={form.pf} onChange={event => setForm({ ...form, pf: Number(event.target.value) })} /></Field>
        <Field label="Other deductions"><input type="number" min="0" step="0.01" required value={form.deduction} onChange={event => setForm({ ...form, deduction: Number(event.target.value) })} /></Field>
      </div>
      <div className="staff-salary-modal-total"><span>Estimated net salary</span><strong>{money(net)}</strong></div>
      {error && <p className="admin-form-error" role="alert">{error}</p>}
      <div className="admin-form-actions"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" disabled={saving || !rider}>{saving ? 'Saving…' : 'Save'}</Button></div>
    </form>
  </Dialog>
}
