import type { ComponentProps } from 'react'
import { Dialog as BaseDialog } from '@/components/ui/Dialog'
import { adminContent, adminText } from './adminText'

export function Dialog({
  title,
  children,
  className = '',
  ...props
}: ComponentProps<typeof BaseDialog>) {
  return (
    <BaseDialog
      {...props}
      title={adminText(title)}
      className={`admin-dialog ${className}`}
    >
      {adminContent(children)}
    </BaseDialog>
  )
}
