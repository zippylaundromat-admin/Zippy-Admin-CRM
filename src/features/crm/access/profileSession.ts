import { demoProfiles, type ProfileKey } from './CrmAccessContext'
const key = 'zippy.demo.crm.profile.v1'
export function readCrmProfile(): ProfileKey {
  try { const stored = sessionStorage.getItem(key); return stored && Object.hasOwn(demoProfiles, stored) ? stored as ProfileKey : 'manager' } catch { return 'manager' }
}
export function saveCrmProfile(profile: ProfileKey) {
  if (!Object.hasOwn(demoProfiles, profile)) return
  try { sessionStorage.setItem(key, profile) } catch { /* Match the workspace's memory-only fallback. */ }
}
