import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { readSupabaseConfig } from './config'

let client: SupabaseClient | undefined

// Admin and CRM share one persisted Supabase Auth session.
export function getSupabaseClient(): SupabaseClient {
  if (!client) {
    const { url, key } = readSupabaseConfig(import.meta.env)
    client = createClient(url, key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: false,
      },
    })
  }
  return client
}
