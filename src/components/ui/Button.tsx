import type { ComponentPropsWithoutRef } from 'react'
import { classNames } from '@/utils/classNames'

const variants = {
  primary: 'border-transparent bg-accent text-accent-ink hover:bg-accent-dark hover:text-white',
  secondary: 'border-primary-soft bg-primary-light text-primary-dark hover:bg-primary-soft',
  ghost: 'border-transparent bg-transparent text-primary-dark hover:bg-primary-light',
} as const

type ButtonProps = ComponentPropsWithoutRef<'button'> & {
  variant?: keyof typeof variants
}

export function Button({ variant = 'primary', className, type = 'button', ...props }: ButtonProps) {
  return (
    <button
      type={type}
      className={classNames(
        'inline-flex min-h-11 items-center justify-center gap-2 rounded-control border px-4 py-2.5 text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none',
        variants[variant], className,
      )}
      {...props}
    />
  )
}
