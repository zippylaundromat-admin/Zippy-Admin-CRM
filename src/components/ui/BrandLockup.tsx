import { BrandMark } from './BrandMark'
export function BrandLockup({ light = false }: { light?: boolean }) {
  return (
    <div className={`brand-lockup${light ? ' brand-lockup-light' : ''}`}>
      <BrandMark className="brand-lockup-mark" />
      <span className="brand-lockup-wordmark">
        zippy<span>LAUNDRY</span>
      </span>
    </div>
  )
}
