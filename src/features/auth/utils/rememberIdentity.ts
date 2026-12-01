import { validateIdentity } from './loginValidation'
const key = 'zippy.admin.remembered-identity.v1'
export function readRememberedIdentity() {
  try {
    const value = localStorage.getItem(key) || ''
    return value.length <= 128 && !validateIdentity(value) ? value : ''
  } catch {
    return ''
  }
}
export function rememberIdentity(identity: string | null) {
  try {
    if (identity) localStorage.setItem(key, identity.trim())
    else localStorage.removeItem(key)
  } catch {
    /* Private browsing or blocked storage must not prevent the demo. */
  }
}
