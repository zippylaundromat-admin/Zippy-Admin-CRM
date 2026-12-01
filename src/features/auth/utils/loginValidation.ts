import { crmCredentials, demoCredentials, type DemoWorkspace } from '../data/demoCredentials'
export type LoginField = 'identity' | 'password'
export type LoginValues = Record<LoginField, string>
export function normalizeMobile(value: string) {
  const compact = value.replace(/[\s()-]/g, '')
  return compact.replace(/^(?:\+91|91)(?=[6-9]\d{9}$)/, '')
}
export function validateIdentity(value: string) {
  const input = value.trim()
  if (!input) return 'Enter your email, username or mobile number.'
  if (input.includes('@'))
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input)
      ? ''
      : 'Enter a valid email address, like name@example.com.'
  if (/^[+\d\s()-]+$/.test(input))
    return /^[6-9]\d{9}$/.test(normalizeMobile(input))
      ? ''
      : 'Enter a valid 10-digit Indian mobile number.'
  return /^[a-z][a-z\d._-]{2,31}$/i.test(input)
    ? ''
    : 'Use a 3–32 character username starting with a letter.'
}
export function validateField(field: LoginField, value: string) {
  if (field === 'identity') return validateIdentity(value)
  if (!value) return 'Enter your password.'
  return value.length < 5
    ? 'Enter the five-character demo password shown below.'
    : ''
}
export function workspaceForDemo(values: LoginValues): DemoWorkspace | null {
  const identity = values.identity.trim().toLowerCase()
  if (identity === crmCredentials.email && values.password === crmCredentials.password) return 'crm'
  if ((identity === demoCredentials.email || identity === demoCredentials.username || normalizeMobile(identity) === demoCredentials.mobile) && values.password === demoCredentials.password) return 'admin'
  // Keep the original public Admin preview account compatible.
  if (identity === 'admin@zippy.demo' && values.password === 'Zippy@123') return 'admin'
  return null
}
export function matchesDemo(values: LoginValues) { return workspaceForDemo(values) !== null }
