import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { CrmEmpty } from './CrmPrimitives'
export function CrmRecordHeader({ title, description, back, backLabel, actions }: { title: string; description: string; back: string; backLabel: string; actions?: ReactNode }) {
  return <div className="crm-record-header"><div><Link className="crm-back-link" to={back}>← {backLabel}</Link><h2>{title}</h2><p>{description}</p></div>{actions && <div className="crm-record-actions">{actions}</div>}</div>
}
export function CrmMissing({ label = 'record', back = '/crm/orders' }: { label?: string; back?: string }) { return <CrmEmpty>This {label} isn’t in the demo workspace. <Link className="crm-text-button" to={back}>Return to the list</Link></CrmEmpty> }
