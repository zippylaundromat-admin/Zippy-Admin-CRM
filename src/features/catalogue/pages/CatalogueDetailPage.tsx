import { ProductAvailabilitySettings } from '@/features/admin/operations/ConfigurationPanels'
import { getProductImage } from '../data/productImage'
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
export function CatalogueDetailPage() {
  const { id } = useParams<'id'>(),
    admin = useAdmin()
  const [editing, setEditing] = useState(false)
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
    (row) => row.itemId === id && row.status !== 'Cancelled',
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
            <Button onClick={() => setEditing(true)}>
              <Icon name="edit" size={17} />
              Edit product
            </Button>
          </>
        }
      />
      <div className="admin-two-column">
        <Panel
          title="Service essentials"
          action={<StatusBadge status={item.status} />}
        >
          <DetailList
            items={[
              ['Category', <Badge key="category">{item.category}</Badge>],
              ['Service code', item.code],
              ['Description', item.description],
              ['Pricing unit', `Per ${item.unit}`],
              ['Rate', `${money(item.rate)} / ${item.unit}`],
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
            {getProductImage(item) ? <img className="admin-product-detail-image" src={getProductImage(item)!.dataUrl} alt={item.name} /> : <span className="catalogue-item-icon">
              <Icon name="shirt" size={30} />
            </span>}
            <strong>
              {money(item.rate)}
              <small> / {item.unit}</small>
            </strong>
            <p>
              From {item.minimum} {item.unit} · {item.turnaround}-hour
              turnaround
            </p>
            <div>
              <span>Minimum service subtotal</span>
              <b>{money(item.rate * item.minimum)}</b>
            </div>
          </div>
          <p className="admin-callout">
            {orders.length} non-cancelled orders reference this service. Editing
            its rate or turnaround does not recalculate those historical orders.
          </p>
        </Panel>
      </div>
      <ProductAvailabilitySettings key={item.id} id={item.id} />
      {editing && (
        <CatalogueForm initial={item} onClose={() => setEditing(false)} />
      )}
    </>
  )
}
