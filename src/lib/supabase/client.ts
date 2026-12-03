import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { readSupabaseConfig } from './config'

let client: SupabaseClient | undefined

// Lazy initialization keeps the existing demo app independent of backend setup.
export function getSupabaseClient(): SupabaseClient {
  if (!client) {
    const { url, key } = readSupabaseConfig(import.meta.env)
    client = createClient(url, key, {
      auth: {
        // Real authentication is deliberately deferred; preserve demo sessions.
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    })
  }
  return client
}
