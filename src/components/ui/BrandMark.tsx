import { classNames } from '@/utils/classNames'

export function BrandMark({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={classNames('grid size-12 shrink-0 place-items-center rounded-2xl bg-primary text-xl font-extrabold text-white shadow-brand', className)}>
      Z
    </span>
  )
}
