import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { AdminContext, useAdmin } from '@/features/admin/context/AdminContext'
import { deleteService, getServicesClient, loadServices, saveService, type ServiceItem, type ServicePermissions } from '../data/servicesRepository'
import type { AdminCatalogueItem } from '../data/productImage'

interface ServicesStore {
  items: ServiceItem[]; loading: boolean; saving: boolean; error: string; signedIn: boolean
  permissions: ServicePermissions; refresh: () => Promise<boolean>
  save: (item: AdminCatalogueItem) => Promise<string | null>
  remove: (id: string) => Promise<{ error: string | null; imageCleanupWarning: string | null }>
}
const ServicesContext = createContext<ServicesStore | null>(null)
export function useServices() {
  const value = useContext(ServicesContext)
  if (!value) throw new Error('ServicesProvider is required')
  return value
}
export function useOptionalServices() { return useContext(ServicesContext) }

export function ServicesProvider({ children }: { children: ReactNode }) {
  const admin = useAdmin()
  const [items, setItems] = useState<ServiceItem[]>([])
  const [permissions, setPermissions] = useState<ServicePermissions>({ canView: false, canManage: false, canUpload: false })
  const [loading, setLoading] = useState(true), [saving, setSaving] = useState(false)
  const [error, setError] = useState(''), [signedIn, setSignedIn] = useState(false)
  const generation = useRef(0), mutation = useRef(false)
  const hydrateCatalogue = admin.hydrateCatalogue
  useEffect(() => { hydrateCatalogue?.(items) }, [items, hydrateCatalogue])
  const refresh = useCallback(async (): Promise<boolean> => {
    const request = ++generation.current
    setLoading(true)
    try {
      const result = await loadServices()
      if (request !== generation.current) return false
      setItems(result.items); setPermissions(result.permissions); setSignedIn(result.signedIn); setError('')
      return true
    } catch (problem) {
      if (request !== generation.current) return false
      setItems([]); setPermissions({ canView: false, canManage: false, canUpload: false })
      setError(problem instanceof Error ? problem.message : 'Unable to load services from Supabase.')
      return false
    } finally { if (request === generation.current) setLoading(false) }
  }, [])
  useEffect(() => {
    void refresh()
    let unsubscribe: (() => void) | undefined
    try {
      const { data } = getServicesClient().auth.onAuthStateChange(() => {
        // Run outside the Auth callback's lock; never retain the prior user's rows.
        generation.current += 1; setItems([]); setPermissions({ canView: false, canManage: false, canUpload: false })
        queueMicrotask(() => { void refresh() })
      })
      unsubscribe = () => data.subscription.unsubscribe()
    } catch { /* refresh reports configuration errors in the Services page. */ }
    return () => { generation.current += 1; unsubscribe?.() }
  }, [refresh])
  async function run(action: () => Promise<void>): Promise<string | null> {
    if (mutation.current) return 'Wait for the current service change to finish.'
    if (!permissions.canManage) return 'An existing staff session with catalogue management permission is required.'
    mutation.current = true; setSaving(true)
    try {
      await action()
      await refresh()
      return null
    } catch (problem) { return problem instanceof Error ? problem.message : typeof problem === 'object' && problem && 'message' in problem ? String(problem.message) : 'Unable to save this service.' }
    finally { mutation.current = false; setSaving(false) }
  }
  const store: ServicesStore = {
    items, loading, saving, error, signedIn, permissions, refresh,
    save: item => run(() => {
      const existing = items.find(row => row.id === item.id)
      const updatedAt = (item as Partial<ServiceItem>).updatedAt
      if (existing && !updatedAt) throw new Error('Refresh this service before saving.')
      if (!existing && updatedAt) throw new Error('This service is no longer available. Refresh before saving.')
      return saveService(item, existing && updatedAt ? { ...existing, updatedAt } : undefined, permissions.canUpload)
    }),
    remove: async id => {
      if (mutation.current) return { error: 'Wait for the current service change to finish.', imageCleanupWarning: null }
      if (!permissions.canManage) return { error: 'An existing staff session with catalogue management permission is required.', imageCleanupWarning: null }
      mutation.current = true
      setSaving(true)
      try {
        const item = items.find(row => row.id === id)
        if (!item) throw new Error('Refresh the service list before deleting this record.')
        const imageCleanupWarning = await deleteService(item, permissions.canView, permissions.canUpload)
        await refresh()
        return { error: null, imageCleanupWarning }
      } catch (problem) {
        return {
          error: problem instanceof Error ? problem.message : typeof problem === 'object' && problem && 'message' in problem ? String(problem.message) : 'Unable to delete this service.',
          imageCleanupWarning: null,
        }
      } finally {
        mutation.current = false
        setSaving(false)
      }
    },
  }
  return <ServicesContext.Provider value={store}><AdminContext.Provider value={{ ...admin,
    state: { ...admin.state, catalogue: items },
    saveItem: () => 'Use Services & Pricing to save services to Supabase.',
    removeRecord: (kind, id) => kind === 'product' ? 'Use Services & Pricing to delete services from Supabase.' : admin.removeRecord(kind, id),
    resetDemo: () => { admin.resetDemo(); hydrateCatalogue?.(items) },
  }}>{children}</AdminContext.Provider></ServicesContext.Provider>
}
