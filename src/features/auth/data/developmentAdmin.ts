export const adminEmail = 'admin@gmail.com'

export function canFillDevelopmentAdmin(): boolean {
  return import.meta.env.DEV && import.meta.env.MODE === 'development'
    && typeof window !== 'undefined'
    && ['localhost', '127.0.0.1', '[::1]', '::1'].includes(window.location.hostname)
}

export async function developmentAdminCredentials(): Promise<{ email: string; password: string } | null> {
  if (!canFillDevelopmentAdmin()) return null
  const response = await fetch(`${import.meta.env.BASE_URL}__dev/admin-credentials`, {
    cache: 'no-store', credentials: 'same-origin', headers: { 'X-Zippy-Development-Autofill': '1' },
  })
  if (!response.ok) throw new Error('Local Admin credentials are unavailable. Restart the development server after configuring .env.development.local.')
  const credentials: unknown = await response.json()
  if (typeof credentials !== 'object' || !credentials || !('email' in credentials) || !('password' in credentials)
    || credentials.email !== adminEmail || typeof credentials.password !== 'string') throw new Error('Local Admin credentials are not configured.')
  return { email: adminEmail, password: credentials.password }
}
