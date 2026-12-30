import { CrmSkeleton } from '@/features/crm/components/CrmPrimitives'
import { lazy, Suspense, useState, type MouseEvent, type ReactNode } from 'react'
import { useRoutes } from 'react-router-dom'
import { Dialog } from '@/features/crm/components/CrmDialog'
import { useCrmAccess } from '../access/CrmAccessContext'

const Order = lazy(() => import('../orders/pages/CrmOrdersDetailPage').then(m => ({ default: m.CrmOrdersDetailPage })))
const Tracking = lazy(() => import('../tracking/pages/CrmTrackingPage').then(m => ({ default: m.CrmTrackingPage })))
const Invoice = lazy(() => import('../billing/pages/CrmInvoicePage').then(m => ({ default: m.CrmInvoicePage })))
const Customer = lazy(() => import('../customers/pages/CrmCustomerDetailPage').then(m => ({ default: m.CrmCustomerDetailPage })))
const Orders = lazy(() => import('../pages/CrmOrdersPage').then(m => ({ default: m.CrmOrdersPage })))
const Delivery = lazy(() => import('../delivery/pages/CrmDeliveryPage').then(m => ({ default: m.CrmDeliveryPage })))
const Collections = lazy(() => import('../pages/CrmCollectionsPage').then(m => ({ default: m.CrmCollectionsPage })))

function PopupContent({ path }: { path: string }) {
  const access = useCrmAccess(), module = path.split('/')[2] ?? ''
  const content = useRoutes([
    { path: 'orders/:id', element: <Order /> },
    { path: 'tracking/:id?', element: <Tracking /> }, { path: 'billing/:id', element: <Invoice /> },
    { path: 'customers/:id', element: <Customer /> }, { path: 'orders', element: <Orders /> },
    { path: 'delivery', element: <Delivery /> },
    { path: 'collections', element: <Collections /> },
  ], path)
  return access.can(module) ? <Suspense fallback={<CrmSkeleton variant="detail" rows={5} />}>{content}</Suspense> : <p className="crm-panel-body">This record is outside your workspace access.</p>
}

// Keep CRM detail links in the workspace; normal navigation and modified clicks stay native.
export function CrmPopupLinks({ children }: { children: ReactNode }) {
  const [path, setPath] = useState<string | null>(null)
  function open(event: MouseEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !(event.target instanceof Element)) return
    const link = event.target.closest<HTMLAnchorElement>('a[href]')
    if (!link || link.target === '_blank' || link.hasAttribute('download')) return
    const rawHref = link.getAttribute('href') ?? ''
    const basename = import.meta.env.BASE_URL.replace(/\/$/, '')
    const href = basename && rawHref.startsWith(`${basename}/`) ? rawHref.slice(basename.length) : rawHref
    const detail = /^\/crm\/(orders|tracking|billing|customers)\/[^/?#]+$/.test(href) && href !== '/crm/orders/new'
    const viewAll = /^view all$/i.test(link.textContent?.trim() ?? '') && ['/crm/orders', '/crm/collections', '/crm/delivery', '/crm/tracking'].includes(href)
    const inPopup = !!link.closest('.crm-route-popup')
    if (detail || viewAll || (inPopup && ['/crm/orders', '/crm/collections', '/crm/delivery', '/crm/tracking'].includes(href))) {
      event.preventDefault()
      event.stopPropagation()
      setPath(href)
    } else if (inPopup && href.startsWith('/crm/')) setPath(null)
  }
  return <div className="crm-popup-boundary" onClickCapture={open}>{children}{path && <Dialog title="Workspace details" className="crm-dialog crm-route-popup" onClose={() => setPath(null)}><div className="crm-popup-content" key={path}><PopupContent path={path} /></div></Dialog>}</div>
}
