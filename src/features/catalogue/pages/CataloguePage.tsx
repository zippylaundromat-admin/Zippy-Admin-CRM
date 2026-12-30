import { AdminSkeleton } from '@/components/admin/Primitives'
import { catalogueCategories } from '../data/categories'
import { hasStartingPrice } from '../data/startingPrice'
import { getProductImageSource } from '../data/productImage'
import { useServices } from '../context/ServicesProvider'
import { RecordActions } from '@/components/admin/RecordActions'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { CatalogueItem } from '@/types/admin'
import { useAdmin } from '@/features/admin/context/AdminContext'
import {
  PageHeading,
  Panel,
  MetricCard,
  SearchBox,
  Badge,
  StatusBadge,
  IconButton,
} from '@/components/admin/Primitives'
import { DataTable, type Column } from '@/components/admin/DataTable'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { CatalogueForm } from '../components/CatalogueForm'
import { money } from '@/utils/date'
import { exportCsv } from '@/utils/exportCsv'
import '../styles/services.css'
export function CataloguePage() {
  const admin = useAdmin()
  const services = useServices()
  const [query, setQuery] = useState(''),
    [category, setCategory] = useState(''),
    [unit, setUnit] = useState('All'),
    [status, setStatus] = useState('All')
  const [editing, setEditing] = useState<CatalogueItem | null | undefined>(
    undefined,
  )
  const rows = admin.state.catalogue.filter(
    (row) =>
      `${row.name} ${row.code} ${row.description}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (category === '' || row.category === category) &&
      (unit === 'All' || row.unit === unit) &&
      (status === 'All' || row.status === status),
  )
  const columns: Column<CatalogueItem>[] = [
    {
      key: 'name',
      label: 'Service / item',
      sortValue: (row) => row.name,
      render: (row) => (
        <Link to={`/catalogue/${row.id}`} className="catalogue-name">
          <span
            className={`catalogue-item-icon ${row.category === 'Premium care' || row.category === 'Dry cleaning' ? 'catalogue-icon-pink' : ''}`}
          >
            {getProductImageSource(row) ? <img className="admin-product-thumbnail" src={getProductImageSource(row)} alt="" /> : <Icon
              name={row.category === 'Premium care' ? 'sparkle' : 'shirt'}
              size={21}
            />}
          </span>
          <span>
            <strong>{row.name}</strong>
            <small>{row.code}</small>
          </span>
        </Link>
      ),
    },
    {
      key: 'category',
      label: 'Category',
      render: (row) => (
        <Badge tone={row.category === 'Premium care' ? 'pink' : 'blue'}>
          {row.category}
        </Badge>
      ),
    },
    {
      key: 'unit',
      label: 'Unit',
      render: (row) => <span className="catalogue-unit">Per {row.unit}</span>,
    },
    {
      key: 'rate',
      label: 'Rate',
      sortValue: (row) => row.rate,
      render: (row) => (
        <strong className="catalogue-rate">
          {money(row.rate)}
          {hasStartingPrice(row.description) ? '+' : ''}
          <small> / {row.unit}</small>
        </strong>
      ),
    },
    {
      key: 'time',
      label: 'Turnaround',
      sortValue: (row) => row.turnaround,
      render: (row) => (
        <span className="admin-inline-icon">
          <Icon name="clock" size={15} />
          {row.turnaround} hours
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Status',
      render: (row) => <span className="catalogue-status-badge"><StatusBadge status={row.status} /></span>,
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (row) => (
        <div className="admin-row-actions">
          <IconButton
            label={`Edit ${row.name}`}
            icon="edit"
            disabled={!services.permissions.canManage || services.saving}
            onClick={() => setEditing(row)}
          />
          <RecordActions kind="product" id={row.id} />
        </div>
      ),
    },
  ]
  return (
    <>
      <PageHeading
        eyebrow="THOUGHTFUL CARE, CLEARLY DEFINED"
        title="Services & Pricing"
        description="Manage services, pricing and availability."
        actions={
          <>
            <Button
              variant="secondary"
              onClick={() =>
                exportCsv(
                  'zippy-catalogue.csv',
                  [
                    'Code',
                    'Name',
                    'Category',
                    'Unit',
                    'Rate INR',
                    'Turnaround hours',
                    'Minimum',
                    'Status',
                  ],
                  rows.map((row) => [
                    row.code,
                    row.name,
                    row.category,
                    row.unit,
                    `${row.rate}${hasStartingPrice(row.description) ? '+' : ''}`,
                    row.turnaround,
                    row.minimum,
                    row.status,
                  ]),
                )
              }
            >
              <Icon name="download" size={17} />
              Export
            </Button>
            <Button disabled={!services.permissions.canManage || services.loading || services.saving} onClick={() => setEditing(null)}>
              <Icon name="plus" size={18} />
              Add service
            </Button>
          </>
        }
      />
      {services.error && <p className="admin-form-error" role="alert">{services.error}</p>}
      {!services.loading && !services.permissions.canManage && <p className="admin-callout">
        Services are read-only. Use an existing authorized Supabase staff session to manage services.
      </p>}
      <div className="admin-metrics four-metrics">
        <MetricCard
          label="Active services"
          value={services.loading ? 'Loading…' :
            admin.state.catalogue.filter((row) => row.status === 'Active')
              .length
          }
          note="Available in the catalogue"
          icon="checkCircle"
          tone="green"
        />
        <MetricCard
          label="Priced per kg"
          value={services.loading ? 'Loading…' :
            admin.state.catalogue.filter((row) => row.unit === 'kg').length
          }
          note="Weight-based laundry care"
          icon="layers"
        />
        <MetricCard
          label="Priced per piece"
          value={services.loading ? 'Loading…' :
            admin.state.catalogue.filter((row) => row.unit === 'piece').length
          }
          note="Individual garment services"
          icon="shirt"
          tone="pink"
        />
        <MetricCard
          label="Priced per item"
          value={services.loading ? 'Loading…' :
            admin.state.catalogue.filter((row) => row.unit === 'item').length
          }
          note="Specialist and premium items"
          icon="sparkle"
        />
      </div>
      <Panel
        title="Services & Pricing"
        description={`${rows.length} matching catalogue entries · Rates shown before any taxes.`}
      >
        <div className="admin-toolbar">
          <SearchBox
            value={query}
            onChange={setQuery}
            label="Search catalogue"
            placeholder="Search service, item or code…"
          />
          <select
            aria-label="Filter category"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            <option value="">All categories</option>
            {catalogueCategories(admin.state.catalogue, false).map(name => <option key={name} value={name}>{name}</option>)}
          </select>
          <select
            aria-label="Filter pricing unit"
            value={unit}
            onChange={(event) => setUnit(event.target.value)}
          >
            <option value="All">All units</option>
            <option value="kg">Per kg</option>
            <option value="piece">Per piece</option>
            <option value="item">Per item</option>
          </select>
          <select
            aria-label="Filter service status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
          >
            <option value="All">All statuses</option>
            <option>Active</option>
            <option>Inactive</option>
          </select>
          {(query ||
            category !== '' ||
            unit !== 'All' ||
            status !== 'All') && (
            <button
              type="button"
              className="admin-text-button"
              onClick={() => {
                setQuery('')
                setCategory('')
                setUnit('All')
                setStatus('All')
              }}
            >
              Clear
            </button>
          )}
        </div>
        <div className="catalogue-services-table">
          {services.loading ? <AdminSkeleton variant="table" /> : <DataTable
            key={`${query}-${category}-${unit}-${status}`}
            rows={rows}
            columns={columns}
            label="Services and item catalogue"
          />}
        </div>
      </Panel>
      {editing !== undefined && (
        <CatalogueForm
          initial={editing}
          onClose={() => setEditing(undefined)}
        />
      )}
    </>
  )
}
