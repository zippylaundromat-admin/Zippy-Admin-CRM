import type { ComponentPropsWithoutRef } from 'react'
import { classNames } from '@/utils/classNames'

export function Surface({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  return <div className={classNames('rounded-panel border border-border bg-surface p-6 shadow-panel sm:p-8', className)} {...props} />
}
