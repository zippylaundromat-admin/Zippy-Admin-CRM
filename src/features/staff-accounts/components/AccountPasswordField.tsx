import { useId } from 'react'
export function AccountPasswordField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const id = useId()
  return <div className="accounts-password-field"><label htmlFor={id}>Password</label><div className="accounts-password-input"><input id={id} type="password" autoComplete="new-password" required minLength={12} maxLength={72} value={value} aria-describedby={`${id}-hint`} onChange={event => onChange(event.target.value)} /></div><small id={`${id}-hint`}>Use 12–72 characters with a letter and number. Passwords are never included in email previews.</small></div>
}
