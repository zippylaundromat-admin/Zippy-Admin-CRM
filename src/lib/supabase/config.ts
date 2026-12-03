export interface SupabaseEnvironment {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string
}

export function readSupabaseConfig(env: SupabaseEnvironment) {
  const url = env.VITE_SUPABASE_URL?.trim()
  const key = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()

  if (url !== 'https://nriywprdmcgqxkukrkla.supabase.co') {
    throw new Error('VITE_SUPABASE_URL must point to the existing nriywprdmcgqxkukrkla project.')
  }
  if (!key || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) {
    throw new Error('Set VITE_SUPABASE_PUBLISHABLE_KEY to the project’s browser-safe publishable key. Secret and service-role keys are not allowed.')
  }

  return { url, key }
}
