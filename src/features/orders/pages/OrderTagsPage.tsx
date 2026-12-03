import { AdminBackButton } from '@/components/admin/AdminBackButton'
import { useParams } from 'react-router-dom'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { PageHeading, EmptyState } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
export function OrderTagsPage() {
  const { id } = useParams<'id'>(),
    admin = useAdmin(),
    order = admin.state.orders.find((row) => row.id === id)
  if (!order)
    return (
      <EmptyState
        as="h1"
        title="This order isn’t here."
        action={<AdminBackButton to="/orders">Back to orders</AdminBackButton>}
      />
    )
  const tags = order.lines.flatMap((line, lineIndex) =>
    Array.from(
      { length: line.unit === 'kg' ? 1 : line.quantity },
      (_, index) => ({
        id: `${order.id}-L${String(lineIndex + 1).padStart(2, '0')}-${String(index + 1).padStart(3, '0')}`,
        name: line.name,
        quantity:
          line.unit === 'kg'
            ? `${line.quantity} kg batch`
            : `${index + 1} of ${line.quantity} ${line.unit}`,
        bag: ((lineIndex + index) % order.bagCount) + 1,
      }),
    ),
  )
  return (
    <>
      <AdminBackButton to={`/orders/${order.id}`}>
        Back to order
      </AdminBackButton>
      <PageHeading
        eyebrow="A PLACE FOR EVERY PIECE"
        title="Bag & item tags."
        description="Human-readable identifiers, ready for a standard printer. No barcode scanning integration."
        actions={
          <Button
            onClick={() => window.print()}
            disabled={order.status === 'Cancelled'}
          >
            Print / save tags
          </Button>
        }
      />
      <section className="ops-print-sheet ops-tag-sheet">
        <header>
          <h2>Zippy Laundry · {order.id}</h2>
          <p>
            {order.snapshot.customer} · {order.snapshot.branch} · {order.status}
          </p>
        </header>
        <h3>Bag tags</h3>
        <div className="ops-tag-grid">
          {Array.from({ length: order.bagCount }, (_, index) => (
            <article className="ops-tag" key={index}>
              <strong>
                ZIPPY · BAG {index + 1} / {order.bagCount}
              </strong>
              <code>
                {order.id}-B{String(index + 1).padStart(2, '0')}
              </code>
              <p>{order.snapshot.customer}</p>
              <small>
                {order.snapshot.branch} · Due {order.dueDate}
              </small>
              <span>
                {order.lines.length} service lines · {order.status}
              </span>
            </article>
          ))}
        </div>
        <h3>Item / batch tags</h3>
        <div className="ops-tag-grid">
          {tags.map((tag) => (
            <article className="ops-tag" key={tag.id}>
              <strong>{tag.name}</strong>
              <code>{tag.id}</code>
              <p>
                {tag.quantity} · Bag {tag.bag}
              </p>
              <small>
                {order.snapshot.customer} · Due {order.dueDate}
              </small>
              <span>identifier · {order.status}</span>
            </article>
          ))}
        </div>
      </section>
    </>
  )
}
