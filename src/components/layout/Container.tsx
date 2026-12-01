import type { ComponentPropsWithoutRef } from 'react'
import { classNames } from '@/utils/classNames'

export function Container({ className, ...props }: ComponentPropsWithoutRef<'div'>) {
  return <div className={classNames('app-container', className)} {...props} />
}
