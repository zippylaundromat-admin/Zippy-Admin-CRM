import { useEffect, useId, useRef, type ReactNode } from 'react'
import { Icon } from '@/components/ui/Icon'

let openDialogs = 0
let originalOverflow = ''

/** CRM-only modal with bounded scrolling and safe nested workflow dialogs. */
export function Dialog({ title, children, onClose, className = '' }: { title: string; children: ReactNode; onClose: () => void; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null), titleId = useId()
  useEffect(() => {
    const dialog = ref.current!
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (openDialogs === 0) originalOverflow = document.body.style.overflow
    openDialogs += 1
    dialog.showModal()
    document.body.style.overflow = 'hidden'
    return () => {
      dialog.close()
      openDialogs -= 1
      if (openDialogs === 0) document.body.style.overflow = originalOverflow
      if (opener?.isConnected && !opener.closest('dialog:not([open])')) opener.focus({ preventScroll: true })
    }
  }, [])
  return <dialog ref={ref} className={`ui-dialog crm-dialog ${className}`} aria-labelledby={titleId}
    onCancel={event => { if (event.target !== event.currentTarget) return; event.preventDefault(); event.stopPropagation(); onClose() }}
    onClick={event => {
      if (event.target !== event.currentTarget) return
      const rect = event.currentTarget.getBoundingClientRect()
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) onClose()
    }}
    onKeyDown={event => {
      if (!(event.target instanceof Element) || event.target.closest('dialog') !== event.currentTarget) return
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); return }
      if (event.key !== 'Tab') return
      event.stopPropagation()
      const elements = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]')].filter(element => element.getClientRects().length && element.closest('dialog') === event.currentTarget)
      const first = elements[0], last = elements.at(-1)
      if (!first || !last) { event.preventDefault(); return }
      if ((!event.shiftKey && document.activeElement === last) || (event.shiftKey && document.activeElement === first)) { event.preventDefault(); (event.shiftKey ? last : first).focus() }
    }}>
    <header className="ui-dialog-heading"><h2 id={titleId}>{title}</h2><button type="button" className="ui-icon-button" aria-label="Close dialog" onClick={onClose}><Icon name="close" /></button></header>
    {children}
  </dialog>
}
