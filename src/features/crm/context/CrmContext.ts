import { createContext, useContext } from 'react'
export interface CrmTask { id: string; branchId: string; title: string; detail: string; date: string; priority: 'Normal' | 'High'; done: boolean }
export interface CrmStore {
  search: string; setSearch: (value: string) => void
  range: 'today' | 'week' | 'month'; setRange: (value: 'today' | 'week' | 'month') => void
  date: string; setDate: (value: string) => void
  from: string; tasks: CrmTask[]; toggleTask: (id: string) => void
  addTask: (input: Omit<CrmTask, 'id' | 'done'>) => string | null
  newTask: boolean; setNewTask: (value: boolean) => void
}
export const CrmContext = createContext<CrmStore | null>(null)
export function useCrm() { const value = useContext(CrmContext); if (!value) throw new Error('CrmProvider is required'); return value }
