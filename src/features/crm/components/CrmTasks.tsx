import { useCrmAccess } from '../access/CrmAccessContext'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { useCrm } from '../context/CrmContext'
import { matchesSearch, inPeriod } from '../utils/filters'
import { CrmBadge, CrmEmpty, CrmPanel, CrmTable } from './CrmPrimitives'
import { displayDate } from '@/utils/date'
export function CrmTasks({ compact = false }: { compact?: boolean }) {
  const access = useCrmAccess(), admin = useAdmin(), crm = useCrm(), [filter, setFilter] = useState('all')
  const rows = crm.tasks.filter(task => (admin.branchId === 'all' || task.branchId === admin.branchId) && (compact ? task.date === crm.date : inPeriod(task.date, crm.from, crm.date)) && matchesSearch(crm.search, task.title, task.detail) && (filter === 'all' || (filter === 'done' ? task.done : !task.done))).sort((a, b) => Number(a.done) - Number(b.done) || a.date.localeCompare(b.date) || Number(b.priority === 'High') - Number(a.priority === 'High'))
  const completed = rows.filter(task => task.done).length
  return <CrmPanel title={compact ? 'Today’s focus' : 'Tasks & follow-ups'} subtitle={compact ? `${displayDate(crm.date)} · ${completed} of ${rows.length} complete` : 'Selected-period follow-ups. Expand a task to review its notes or update completion.'} className={compact ? 'crm-focus-panel' : ''} action={compact ? <Link to="/crm/tasks" className="crm-text-button">View all</Link> : <button type="button" className="crm-text-button" onClick={() => crm.setNewTask(true)}>+ Add task</button>}>
    <div className="crm-task-filters"><div className="crm-tabs" role="group" aria-label="Filter CRM tasks">{[{ key: 'all', label: 'All' }, { key: 'open', label: 'To do' }, { key: 'done', label: 'Done' }].map(item => <button type="button" key={item.key} aria-pressed={filter === item.key} onClick={() => setFilter(item.key)}>{item.label}</button>)}</div></div>
    {compact ? rows.length ? <div className="crm-task-list">{rows.slice(0, 5).map(task => <div className={`crm-task ${task.done ? 'is-done' : ''}`} key={task.id}><input type="checkbox" disabled={!access.can('tasks', 'manage')} aria-label={`Mark ${task.title} ${task.done ? 'incomplete' : 'complete'}`} checked={task.done} onChange={() => crm.toggleTask(task.id)} /><div><strong>{task.title}</strong><p>{task.detail}</p><div className="crm-task-meta"><span>{admin.state.branches.find(branch => branch.id === task.branchId)?.name}</span>{task.priority === 'High' && !task.done && <CrmBadge status="High" />}</div></div></div>)}</div> : <CrmEmpty>No tasks match this view. Add a follow-up or adjust your filters.</CrmEmpty> : <CrmTable rows={rows} label="CRM tasks and follow-ups" columns={[
      { key: 'task', label: 'Task', render: task => task.title },
      { key: 'branch', label: 'Branch', render: task => admin.state.branches.find(branch => branch.id === task.branchId)?.name },
      { key: 'date', label: 'Due date', render: task => displayDate(task.date) },
      { key: 'status', label: 'Status', render: task => <CrmBadge status={task.done ? 'Completed' : 'To do'} /> },
      { key: 'priority', label: 'Priority', render: task => <CrmBadge status={task.priority} /> },
      { key: 'notes', label: 'Follow-up notes', render: task => task.detail },
      { key: 'actions', label: 'Completion', render: task => <label className="crm-check-row"><input type="checkbox" disabled={!access.can('tasks', 'manage')} aria-label={`Mark ${task.title} ${task.done ? 'incomplete' : 'complete'}`} checked={task.done} onChange={() => crm.toggleTask(task.id)} /><span>{task.done ? 'Completed — uncheck to reopen' : 'Mark task completed'}</span></label> },
    ]} />}
    {compact && <button type="button" disabled={!access.can('tasks', 'manage')} className="crm-add-task" onClick={() => crm.setNewTask(true)}>+ Plan the next step</button>}
  </CrmPanel>
}
