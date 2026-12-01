import type { ComponentPropsWithoutRef, ReactNode } from 'react'
import { Icon } from './Icon'
import { classNames } from '@/utils/classNames'

type TextFieldProps = ComponentPropsWithoutRef<'input'> & {
  id: string
  label: string
  error?: string
  leading?: ReactNode
  trailing?: ReactNode
}
export function TextField({
  id,
  label,
  error,
  leading,
  trailing,
  className,
  ...props
}: TextFieldProps) {
  const describedBy =
    [props['aria-describedby'], error ? `${id}-error` : '']
      .filter(Boolean)
      .join(' ') || undefined
  return (
    <div className={classNames('form-field', error && 'form-field-invalid')}>
      <label htmlFor={id}>{label}</label>
      <div className="form-field-control">
        {leading && <span className="form-field-leading">{leading}</span>}
        <input
          {...props}
          id={id}
          className={classNames(
            'form-field-input',
            !leading && 'form-field-no-icon',
            className,
          )}
          aria-invalid={!!error}
          aria-describedby={describedBy}
        />
        {trailing && <span className="form-field-trailing">{trailing}</span>}
      </div>
      {error && (
        <p id={`${id}-error`} className="form-field-error">
          <Icon name="info" size={14} />
          {error}
        </p>
      )}
    </div>
  )
}
