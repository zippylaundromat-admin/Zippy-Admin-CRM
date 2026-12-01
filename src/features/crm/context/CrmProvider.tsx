import { useCrmAccess } from '../access/CrmAccessContext'
import { useRef, useState, type ReactNode } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { dayKey, makeId, shiftDay } from '@/utils/date'
import { CrmContext, type CrmTask } from './CrmContext'
export function CrmProvider({ children }: { children: ReactNode }) {
  const access = useCrmAccess(), admin = useAdmin(), [search, setSearch] = useState(''), [range, setRange] = useState<'today' | 'week' | 'month'>('today'), [date, setDate] = useState(dayKey), [newTask, setNewTask] = useState(false)
  const [tasks, updateTasks] = useState<CrmTask[]>(() => [
    ...admin.state.tasks.map((task, index) => ({ ...task, date: dayKey(), priority: index === 0 ? 'High' as const : 'Normal' as const })),
    { id: 'CRM-TASK-5', branchId: 'BR-001', title: 'Follow up on pending collections', detail: 'Review dues and record confirmed payments.', date: dayKey(), priority: 'High', done: false },
    { id: 'CRM-TASK-6', branchId: 'BR-002', title: 'Check ready orders with the branch', detail: 'Confirm handover plans with the operations team.', date: dayKey(), priority: 'Normal', done: false },
  ]), ref = useRef(tasks)
  function toggleTask(id: string) { if (!access.can('tasks', 'manage') || !ref.current.some(task => task.id === id && access.canBranch(task.branchId))) { admin.notify('This role cannot update that task.'); return } const next = ref.current.map(task => task.id === id ? { ...task, done: !task.done } : task); ref.current = next; updateTasks(next); admin.notify('Task updated in this CRM demo.') }
  function addTask(input: Omit<CrmTask, 'id' | 'done'>) {
    if (!access.can('tasks', 'manage') || !access.canBranch(input.branchId)) return 'Your demo role or assigned branches do not allow this task.'
    if (input.title.trim().length < 3 || input.title.trim().length > 100 || input.detail.length > 300) return 'Use a title of 3–100 characters and notes of up to 300 characters.'
    if (!admin.state.branches.some(branch => branch.id === input.branchId && branch.status === 'Active')) return 'Choose an active branch.'
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date) || input.date < shiftDay(dayKey(), -30) || input.date > shiftDay(dayKey(), 30)) return 'Choose a date within 30 days of today.'
    const next = [{ ...input, title: input.title.trim(), detail: input.detail.trim(), id: makeId('CRM-TASK'), done: false }, ...ref.current]; ref.current = next; updateTasks(next); admin.notify('Task added to the CRM worklist.'); return null
  }
  return <CrmContext.Provider value={{ search, setSearch, range, setRange, date, setDate, from: shiftDay(date, range === 'today' ? 0 : range === 'week' ? -6 : -29), tasks: tasks.filter(task => access.canBranch(task.branchId)), toggleTask, addTask, newTask, setNewTask }}>{children}</CrmContext.Provider>
}
