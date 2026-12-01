import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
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
        title="This service isn’t in the demo catalogue."
        action={
          <Link to="/catalogue" className="admin-text-button">
            Back to catalogue
          </Link>
        }
      />
    )
  const orders = admin.state.orders.filter(
    (row) => row.itemId === id && row.status !== 'Cancelled',
  )
  return (
    <>
      <Link to="/catalogue" className="admin-back-link">
        Back to catalogue
      </Link>
      <PageHeading
        eyebrow={`GLOBAL CATALOGUE · ${item.code}`}
        title={item.name}
        description={item.description}
        actions={
          <Button onClick={() => setEditing(true)}>
            <Icon name="edit" size={17} />
            Edit service / item
          </Button>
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
            <span className="catalogue-item-icon">
              <Icon name="shirt" size={30} />
            </span>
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
            {orders.length} non-cancelled demo orders reference this service.
            Editing its rate or turnaround does not recalculate those historical
            orders. Tax, pickup slots and booking rules are not configured in
            Part 1.
          </p>
        </Panel>
      </div>
      {editing && (
        <CatalogueForm initial={item} onClose={() => setEditing(false)} />
      )}
    </>
  )
}
