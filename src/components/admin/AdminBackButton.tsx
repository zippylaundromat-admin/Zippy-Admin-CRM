import type { ComponentPropsWithoutRef } from 'react'
import { Link, type LinkProps } from 'react-router-dom'
import { Icon } from '@/components/ui/Icon'
import { classNames } from '@/utils/classNames'
import './admin-back-button.css'

type AdminBackButtonProps = LinkProps | Omit<ComponentPropsWithoutRef<'button'>, 'type'>

export function AdminBackButton(props: AdminBackButtonProps) {
  const content = (
    <>
      <Icon name="chevron" size={16} className="admin-back-button-icon" />
      <span>{props.children ?? 'Back'}</span>
    </>
  )
  if ('to' in props) {
    const { children: _children, className, ...linkProps } = props
    return (
      <Link {...linkProps} className={classNames('admin-back-button', className)}>
        {content}
      </Link>
    )
  }
  const { children: _children, className, ...buttonProps } = props
  return (
    <button {...buttonProps} type="button" className={classNames('admin-back-button', className)}>
      {content}
    </button>
  )
}
