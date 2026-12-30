import { setDemoSession } from '../utils/demoSession'
import { Navigate } from 'react-router-dom'
import { useEffect, useState } from 'react'
import { AdminRoot } from '@/app/AdminRoot'
import { getSupabaseClient } from '@/lib/supabase/client'
import { readAdminSession, signOutAdmin, type AdminSession } from '../utils/adminAuth'
export function AdminWorkspaceBoundary() {
  const [state, setState] = useState<{ loading: boolean; session: AdminSession | null; error: string }>({ loading: true, session: null, error: '' })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let live = true, generation = 0
    let unsubscribe: (() => void) | undefined
    async function restore() {
      const current = ++generation
      try {
        const session = await readAdminSession()
        setDemoSession(session ? 'admin' : null)
        if (live && current === generation) setState({ loading: false, session, error: '' })
      } catch {
        if (live && current === generation) setState({ loading: false, session: null, error: 'Unable to verify your Admin session. Please check your connection and try again.' })
      }
    }
    void restore()
    const client = getSupabaseClient()
    const channel = client.channel('admin-workspace-access')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'role_assignments' }, () => void restore())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'roles' }, () => void restore())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'role_permissions' }, () => void restore())
      .subscribe()
    const interval = window.setInterval(() => { if (document.visibilityState === 'visible') void restore() }, 30000)
    try {
      const { data } = getSupabaseClient().auth.onAuthStateChange((event, session) => {
        if (event === 'SIGNED_OUT' || !session) {
          generation += 1
          if (live) setState({ loading: false, session: null, error: '' })
          return
        }
        // Do not await Supabase methods while its Auth notification lock is held.
        setTimeout(() => { if (live) void restore() }, 0)
      })
      unsubscribe = () => data.subscription.unsubscribe()
    } catch {
      setState({ loading: false, session: null, error: 'Admin authentication is not configured.' })
    }
    return () => { live = false; generation += 1; unsubscribe?.(); window.clearInterval(interval); void client.removeChannel(channel) }
  }, [attempt])
  if (state.loading) return <main className="grid min-h-svh place-items-center"><p role="status">Restoring your Admin session…</p></main>
  if (state.error) return <main className="grid min-h-svh place-items-center"><div><p role="alert">{state.error}</p><button type="button" onClick={() => { setState({ loading: true, session: null, error: '' }); setAttempt(value => value + 1) }}>Retry</button><button type="button" onClick={() => { void signOutAdmin().then(() => setState({ loading: false, session: null, error: '' })).catch(() => setState(previous => ({ ...previous, error: 'Unable to sign out. Please retry when connected.' }))) }}>Sign out</button></div></main>
  return state.session ? <AdminRoot session={state.session} /> : <Navigate to="/login" replace />
}
