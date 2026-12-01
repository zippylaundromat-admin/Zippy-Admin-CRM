import { createContext, useContext } from 'react'
export const crmModules = ['dashboard', 'customers', 'orders', 'billing', 'tracking', 'delivery', 'payments', 'wallet', 'collections', 'expenses', 'staff', 'inventory', 'offers', 'reports', 'tasks'] as const
export type CrmModule = typeof crmModules[number]
export const demoProfiles = {
  manager: { label: 'Branch Manager', branches: ['BR-001', 'BR-002'], view: [...crmModules], manage: [...crmModules], approve: ['expenses', 'staff'] },
  executive: { label: 'CRM Executive', branches: ['BR-001'], view: [...crmModules], manage: ['customers', 'orders', 'billing', 'tracking', 'delivery', 'payments', 'collections', 'staff', 'inventory', 'tasks'], approve: [] },
  finance: { label: 'Finance Executive', branches: ['BR-002'], view: ['dashboard', 'customers', 'orders', 'billing', 'payments', 'wallet', 'collections', 'expenses', 'reports', 'tasks'], manage: ['billing', 'payments', 'wallet', 'collections', 'expenses', 'tasks'], approve: ['expenses'] },
  viewer: { label: 'Read-only Viewer', branches: ['BR-001'], view: [...crmModules], manage: [], approve: [] },
} satisfies Record<string, { label: string; branches: string[]; view: string[]; manage: string[]; approve: string[] }>
export type ProfileKey = keyof typeof demoProfiles
export interface AccessStore { profile: ProfileKey; setProfile: (profile: ProfileKey) => void; can: (module: string, action?: 'view' | 'manage' | 'approve') => boolean; canBranch: (branchId: string) => boolean }
export const CrmAccessContext = createContext<AccessStore | null>(null)
export function useCrmAccess() { const value = useContext(CrmAccessContext); if (!value) throw new Error('CrmAccessProvider is required'); return value }
