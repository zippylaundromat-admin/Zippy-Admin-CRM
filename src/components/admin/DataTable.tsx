import { adminContent } from './adminText'
import { useId, useState, type ReactNode } from 'react'
import { Icon } from '@/components/ui/Icon'
import { EmptyState } from './Primitives'
export interface Column<T> {
  key: string
  label: string
  render: (row: T) => ReactNode
  sortValue?: (row: T) => string | number
  align?: 'right'
}
export function DataTable<T extends { id: string }>({
  rows,
  columns,
  label,
  pageSize = 6,
}: {
  rows: T[]
  columns: Column<T>[]
  label: string
  pageSize?: number
}) {
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(pageSize)
  const [sort, setSort] = useState<{ key: string; asc: boolean } | null>(null)
  const id = useId()
  const column = columns.find((item) => item.key === sort?.key)
  const ordered = [...rows]
  if (sort && column?.sortValue) {
    const value = column.sortValue
    ordered.sort((a, b) => {
      const first = value(a),
        second = value(b)
      return (
        (typeof first === 'number' && typeof second === 'number'
          ? first - second
          : String(first).localeCompare(String(second), 'en', {
              numeric: true,
            })) * (sort.asc ? 1 : -1)
      )
    })
  }
  const count = Math.max(1, Math.ceil(rows.length / size)),
    current = Math.min(page, count)
  const start = (current - 1) * size
  return (
    <div className="admin-table-wrap">
      {rows.length ? (
        <>
          {columns.some((item) => item.sortValue) && (
            <div className="admin-table-sort">
              <label htmlFor={`${id}-sort`}>Sort by</label>
              <select
                id={`${id}-sort`}
                value={sort?.key ?? ''}
                onChange={(event) => {
                  setSort(
                    event.target.value
                      ? { key: event.target.value, asc: true }
                      : null,
                  )
                  setPage(1)
                }}
              >
                <option value="">Default order</option>
                {columns
                  .filter((item) => item.sortValue)
                  .map((item) => (
                    <option key={item.key} value={item.key}>
                      {item.label}
                    </option>
                  ))}
              </select>
              {sort && (
                <button
                  type="button"
                  className="admin-text-button"
                  onClick={() => {
                    setSort({ ...sort, asc: !sort.asc })
                    setPage(1)
                  }}
                  aria-label={sort.asc ? 'Sort descending' : 'Sort ascending'}
                >
                  {sort.asc ? 'Ascending' : 'Descending'}
                </button>
              )}
            </div>
          )}
          <div
            className="admin-table-scroll"
            role="region"
            aria-label={label}
            tabIndex={0}
          >
            <table className="admin-table" role="table">
              <caption className="sr-only">{label}</caption>
              <thead role="rowgroup">
                <tr role="row">
                  {columns.map((item) => (
                    <th
                      scope="col"
                      role="columnheader"
                      key={item.key}
                      className={item.align === 'right' ? 'text-right' : ''}
                      aria-sort={
                        sort?.key === item.key
                          ? sort.asc
                            ? 'ascending'
                            : 'descending'
                          : undefined
                      }
                    >
                      {item.sortValue ? (
                        <button
                          type="button"
                          onClick={() => {
                            setSort({
                              key: item.key,
                              asc: sort?.key === item.key ? !sort.asc : true,
                            })
                            setPage(1)
                          }}
                        >
                          {item.label}
                          <span aria-hidden="true">
                            {sort?.key === item.key
                              ? sort.asc
                                ? '↑'
                                : '↓'
                              : '↕'}
                          </span>
                        </button>
                      ) : (
                        item.label
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody role="rowgroup">
                {ordered.slice(start, start + size).map((row) => (
                  <tr key={row.id} role="row">
                    {columns.map((item) => (
                      <td
                        role="cell"
                        key={item.key}
                        data-label={item.label}
                        className={item.align === 'right' ? 'text-right' : ''}
                      >
                        {adminContent(item.render(row))}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <footer className="admin-pagination">
            <span>
              {start + 1}–{Math.min(start + size, rows.length)} of {rows.length}{' '}
              records
            </span>
            <div>
              <label htmlFor={id}>Rows</label>
              <select
                id={id}
                value={size}
                onChange={(event) => {
                  setSize(Number(event.target.value))
                  setPage(1)
                }}
              >
                {[6, 12, 24].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
              <button
                type="button"
                aria-label="Previous page"
                disabled={current === 1}
                onClick={() => setPage(current - 1)}
              >
                <Icon name="chevron" className="rotate-180" size={16} />
              </button>
              <span>
                {current} / {count}
              </span>
              <button
                type="button"
                aria-label="Next page"
                disabled={current === count}
                onClick={() => setPage(current + 1)}
              >
                <Icon name="chevron" size={16} />
              </button>
            </div>
          </footer>
        </>
      ) : (
        <EmptyState />
      )}
    </div>
  )
}
