import { useId, useState } from 'react'
import { Icon } from '@/components/ui/Icon'
import { Button } from '@/components/ui/Button'
import { makeId } from '@/utils/date'
export function DemoPasswordField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [visible, setVisible] = useState(false), id = useId()
  return <div className="accounts-password-field">
    <label htmlFor={id}>Demo password</label>
    <div className="accounts-password-input"><input id={id} type={visible ? 'text' : 'password'} autoComplete="new-password" required minLength={8} maxLength={72} value={value} aria-describedby={`${id}-hint`} onChange={event => onChange(event.target.value)} /><button type="button" aria-label={visible ? 'Hide demo password' : 'Show demo password'} aria-pressed={visible} onClick={() => setVisible(!visible)}><Icon name={visible ? 'eyeOff' : 'eye'} size={18} /></button></div>
    <div className="accounts-password-help"><small id={`${id}-hint`}>8–72 characters, with a letter and number, no spaces. Use sample credentials only.</small><Button variant="secondary" onClick={() => onChange(`Zippy0!${makeId('DEMO').slice(5)}`)}>Generate password</Button></div>
  </div>
}
