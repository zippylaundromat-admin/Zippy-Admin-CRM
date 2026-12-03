import { useState, type FormEvent } from 'react'
import { Dialog } from '@/components/admin/AdminDialog'
import { Panel } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { useAdmin } from '../context/AdminContext'
import { saveOperations, useOperations, type Values, type Rows } from './store'
import './operations.css'

export interface SettingField { key: string; label: string; type?: 'text' | 'number' | 'time' | 'date' | 'select' | 'toggle' | 'choices'; options?: { value: string; label: string }[]; min?: number; max?: number; step?: number; required?: boolean }
export interface SettingGroup { key: string; title: string; fields: SettingField[]; empty: Record<string, string | number | boolean> }
export function OperationalSettings({ storageKey, title, summary, defaults, fields, groups = [], validate }: {
  storageKey: string; title: string; summary: string | ((value: Values) => string); defaults: Values; fields: SettingField[]; groups?: SettingGroup[]; validate?: ((value: Values) => string | null) | undefined
}) {
  const value = useOperations(storageKey, defaults), [open, setOpen] = useState(false)
  return <Panel title={title} className="aop-panel" action={<Button variant="secondary" onClick={() => setOpen(true)}>Configure</Button>}>
    <div className="aop-summary"><span>{typeof summary === 'function' ? summary(value) : summary}</span></div>
    {open && <SettingsEditor title={title} initial={value} fields={fields} groups={groups} validate={validate} onClose={() => setOpen(false)} onSave={next => saveOperations(storageKey, next)} />}
  </Panel>
}
function SettingsEditor({ title, initial, fields, groups, validate, onClose, onSave }: {
  title: string; initial: Values; fields: SettingField[]; groups: SettingGroup[]; validate?: ((value: Values) => string | null) | undefined; onClose: () => void; onSave: (value: Values) => void
}) {
  const admin = useAdmin(), [draft, setDraft] = useState<Values>(() => structuredClone(initial)), [tab, setTab] = useState('settings'), [error, setError] = useState('')
  const update = (key: string, value: Values[string]) => { setDraft(old => ({ ...old, [key]: value })); setError('') }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    // All tab fields stay mounted so native validation also covers hidden sections.
    const invalid = Array.from(form.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input,select')).find(input => !input.checkValidity())
    if (invalid) { setTab(invalid.closest<HTMLElement>('[data-tab]')?.dataset['tab'] ?? 'settings'); setError('Complete the highlighted fields before saving.'); requestAnimationFrame(() => invalid.reportValidity()); return }
    const blank = Array.from(form.querySelectorAll<HTMLInputElement>('input[required]')).some(input => input.type === 'text' && !input.value.trim())
    if (blank) { setError('Required names and descriptions cannot be blank.'); return }
    const problem = validate?.(draft)
    if (problem) { setError(problem); return }
    onSave(draft); admin.notify(`${title} saved.`); onClose()
  }
  return <Dialog title={title} onClose={onClose} className="aop-dialog"><form className="aop-form" noValidate onSubmit={submit}>
    {groups.length > 0 && <div className="aop-tabs" role="group" aria-label={`${title} sections`}>{[{ key: 'settings', title: 'Settings' }, ...groups].map(group => <button type="button" key={group.key} aria-pressed={tab === group.key} onClick={() => setTab(group.key)}>{group.title}{group.key !== 'settings' && <small>{(draft[group.key] as Rows).length}</small>}</button>)}</div>}
    <div className="aop-editor-content">
      <div className="aop-grid" data-tab="settings" hidden={tab !== 'settings'}>{fields.map(field => <SettingInput key={field.key} field={field} value={draft[field.key]} onChange={value => update(field.key, value)} />)}</div>
      {groups.map(group => <section key={group.key} data-tab={group.key} hidden={tab !== group.key}>
        <div className="aop-section-heading"><h3>{group.title}</h3><button type="button" className="admin-text-button" disabled={(draft[group.key] as Rows).length >= 30} onClick={() => update(group.key, [...draft[group.key] as Rows, { ...group.empty }])}>+ Add row</button></div>
        {(draft[group.key] as Rows).map((row, index) => <div className="aop-repeat-row" key={index}><div className="aop-grid">{group.fields.map(field => <SettingInput key={field.key} field={field} value={row[field.key]} onChange={value => update(group.key, (draft[group.key] as Rows).map((item, i) => i === index ? { ...item, [field.key]: value as string | number | boolean } : item))} />)}</div><button type="button" className="aop-remove" aria-label={`Remove ${group.title.toLowerCase()} row ${index + 1}`} onClick={() => update(group.key, (draft[group.key] as Rows).filter((_, i) => i !== index))}>Remove</button></div>)}
        {!(draft[group.key] as Rows).length && <p className="aop-empty">No {group.title.toLowerCase()} configured.</p>}
      </section>)}
    </div>
    {error && <p className="admin-form-error" role="alert">{error}</p>}
    <footer className="aop-footer"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit">Save changes</Button></footer>
  </form></Dialog>
}
export function SettingInput({ field, value, onChange }: { field: SettingField; value: Values[string] | undefined; onChange: (value: Values[string]) => void }) {
  if (field.type === 'choices') return <fieldset className="aop-choices"><legend>{field.label}</legend>{field.options?.map(option => <label key={option.value}><input type="checkbox" checked={(value as string[] ?? []).includes(option.value)} onChange={event => onChange(event.target.checked ? [...(value as string[] ?? []), option.value] : (value as string[] ?? []).filter(id => id !== option.value))} />{option.label}</label>)}</fieldset>
  if (field.type === 'toggle') return <label className="aop-toggle"><input type="checkbox" checked={!!value} onChange={event => onChange(event.target.checked)} /><span>{field.label}</span></label>
  return <label className="aop-field"><span>{field.label}</span>{field.type === 'select' ? <select required={field.required} value={String(value ?? '')} onChange={event => onChange(event.target.value)}>{field.options?.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</select> : <input type={field.type ?? 'text'} required={field.required} min={field.min} max={field.max} step={field.step} maxLength={250} value={String(value ?? '')} onChange={event => onChange(field.type === 'number' ? (event.target.value === '' ? '' : Number(event.target.value)) : event.target.value)} />}</label>
}
