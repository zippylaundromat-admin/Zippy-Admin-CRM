import { AdminSkeleton } from '@/components/admin/Primitives'
import { getProductImageSource } from '../data/productImage'
import { hasStartingPrice } from '../data/startingPrice'
import { useServices } from '../context/ServicesProvider'
import { RecordActions } from '@/components/admin/RecordActions'
import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import {
  PageHeading,
  Panel,
  DetailList,
  Badge,
  StatusBadge,
  EmptyState,
} from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { CatalogueForm } from '../components/CatalogueForm'
import { money } from '@/utils/date'
import '../styles/services.css'
export function CatalogueDetailPage() {
  const { id } = useParams<'id'>(),
    admin = useAdmin()
  const [editing, setEditing] = useState(false)
  const services = useServices()
  if (services.loading) return <AdminSkeleton variant="detail" />
  if (services.error) return <><p className="admin-form-error" role="alert">{services.error}</p><Button onClick={() => { void services.refresh() }}>Retry</Button></>
  const item = admin.state.catalogue.find((row) => row.id === id)
  if (!item)
    return (
      <EmptyState
        as="h1"
        title="This service isn’t in the catalogue."
        action={
          <AdminBackButton to="/catalogue">Back to catalogue</AdminBackButton>
        }
      />
    )
  const orders = admin.state.orders.filter(
    (row) => (row.itemId === id || row.lines.some(line => line.itemId === id)) && row.status !== 'Cancelled',
  )
  return (
    <>
      <AdminBackButton to="/catalogue">Back to catalogue</AdminBackButton>
      <PageHeading
        eyebrow={`GLOBAL CATALOGUE · ${item.code}`}
        title={item.name}
        description={item.description}
        actions={
          <>
            <RecordActions kind="product" id={item.id} detail />
            <Button disabled={!services.permissions.canManage || services.saving} onClick={() => setEditing(true)}>
              <Icon name="edit" size={17} />
              Edit service
            </Button>
          </>
        }
      />
      <div className="admin-two-column">
        <Panel
          title="Service essentials"
          action={<span className="catalogue-status-badge"><StatusBadge status={item.status} /></span>}
        >
          <DetailList
            items={[
              ['Category', <Badge key="category">{item.category}</Badge>],
              ['Service code', item.code],
              ['Description', item.description],
              ['Pricing unit', `Per ${item.unit}`],
              ['Rate', `${money(item.rate)}${hasStartingPrice(item.description) ? '+' : ''} / ${item.unit}`],
              ['Minimum quantity', `${item.minimum} ${item.unit}`],
              ['Turnaround', `${item.turnaround} hours`],
              ['Availability', item.status],
            ]}
          />
        </Panel>
        <Panel
          title="Rate & turnaround preview"
          description="Illustrative base price using the current catalogue settings."
        >
          <div className="catalogue-price-preview">
            {getProductImageSource(item) ? <img className="admin-product-detail-image" src={getProductImageSource(item)} alt={item.name} /> : <span className="catalogue-item-icon">
              <Icon name="shirt" size={30} />
            </span>}
            <strong>
              {money(item.rate)}
              {hasStartingPrice(item.description) ? '+' : ''}
              <small> / {item.unit}</small>
            </strong>
            <p>
              From {item.minimum} {item.unit} · {item.turnaround}-hour
              turnaround
            </p>
            <div>
              <span>Minimum service subtotal</span>
              <b>{money(item.rate * item.minimum)}{hasStartingPrice(item.description) ? '+' : ''}</b>
            </div>
          </div>
          <p className="admin-callout">
            {orders.length} non-cancelled orders reference this service. Editing
            its rate or turnaround does not recalculate those historical orders.
          </p>
        </Panel>
      </div>
      <Panel title="Common branch pricing"><p>This service uses the same rate, minimum quantity and turnaround at every branch.</p></Panel>
      {editing && (
        <CatalogueForm initial={item} onClose={() => setEditing(false)} />
      )}
    </>
  )
}
