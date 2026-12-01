import { useState, type FormEvent } from 'react'
import { Dialog } from '@/components/ui/Dialog'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useCrm, type CrmTask } from '../context/CrmContext'
import { dayKey, shiftDay } from '@/utils/date'
export function CrmTaskDialog({ onClose }: { onClose: () => void }) {
  const admin = useAdmin(), crm = useCrm()
  const [title, setTitle] = useState(''), [detail, setDetail] = useState(''), [date, setDate] = useState(crm.date), [priority, setPriority] = useState<CrmTask['priority']>('Normal'), [branchId, setBranchId] = useState(admin.branchId === 'all' ? admin.state.branches.find(branch => branch.status === 'Active')?.id ?? '' : admin.branchId), [error, setError] = useState('')
  function submit(event: FormEvent) { event.preventDefault(); const result = crm.addTask({ title, detail, date, priority, branchId }); if (result) setError(result); else { crm.setDate(date); crm.setSearch(''); if (admin.branchId !== 'all' && admin.branchId !== branchId) admin.setBranchId(branchId); onClose() } }
  return <Dialog title="Make room for the next step" onClose={onClose} className="crm-dialog"><form className="crm-form" onSubmit={submit}>
    <p>Add a follow-up to your CRM worklist.</p><label>Task title<input autoFocus required minLength={3} maxLength={100} value={title} onChange={event => setTitle(event.target.value)} /></label>
    <div className="crm-form-grid"><label>Branch<select required value={branchId} onChange={event => setBranchId(event.target.value)}>{admin.state.branches.filter(branch => branch.status === 'Active').map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label><label>Due date<input type="date" required min={shiftDay(dayKey(), -30)} max={shiftDay(dayKey(), 30)} value={date} onChange={event => setDate(event.target.value)} /></label></div>
    <label>Priority<select value={priority} onChange={event => setPriority(event.target.value as CrmTask['priority'])}><option>Normal</option><option>High</option></select></label><label>Notes<textarea maxLength={300} value={detail} onChange={event => setDetail(event.target.value)} /></label>
    {error && <p className="crm-error" role="alert">{error}</p>}<div className="crm-dialog-actions"><button type="button" className="crm-button crm-button-light" onClick={onClose}>Cancel</button><button type="submit" className="crm-button">Add task</button></div>
  </form></Dialog>
}
