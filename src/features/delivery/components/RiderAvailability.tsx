import { useState } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import { Avatar, Panel, StatusBadge } from '@/components/admin/Primitives'
import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import './rider-availability.css'

const pageSize = 3
export function RiderAvailability() {
  const admin = useAdmin()
  const [position, setPosition] = useState({ scope: '', page: 1 }), [selectedId, setSelectedId] = useState<string | null>(null)
  const riders = admin.state.agents.filter(rider => admin.branchId === 'all' || rider.branchId === admin.branchId)
  const scope = `${admin.branchId}:${riders.map(rider => rider.id).join('|')}`
  const pageCount = Math.max(1, Math.ceil(riders.length / pageSize)), page = Math.min(position.scope === scope ? position.page : 1, pageCount)
  const selected = riders.find(rider => rider.id === selectedId)
  const branchName = (id: string) => admin.state.branches.find(branch => branch.id === id)?.name ?? id
  const activeTasks = (id: string) => admin.state.deliveries.filter(task => task.agentId === id && ['Scheduled', 'On route'].includes(task.status))
  const tasks = selected ? activeTasks(selected.id) : []
  return <><Panel title="Rider availability" description="Active workload includes scheduled and on-route tasks." className="admin-rider-availability">
    <div className="adr-grid" aria-label="Available branch riders">{riders.slice((page - 1) * pageSize, page * pageSize).map(rider => {
      const load = activeTasks(rider.id).length
      return <button type="button" className="adr-card" key={rider.id} onClick={() => setSelectedId(rider.id)} aria-label={`View rider details for ${rider.name}`} aria-haspopup="dialog">
        <span className="adr-card-heading"><Avatar name={rider.name} /><span className="adr-identity"><strong>{rider.name}</strong><small>{branchName(rider.branchId)}</small></span><span className="adr-view"><Icon name="eye" size={17} /><span>View</span></span></span>
        <span className="adr-card-footer"><span className="adr-workload"><Icon name="truck" size={16} /><span><strong>{load}/{rider.capacity}</strong> active tasks</span></span><StatusBadge status={rider.status} /></span>
      </button>
    })}</div>
    {!riders.length && <p className="adr-empty">No riders in this branch.</p>}
    <footer className="adr-pagination"><span aria-live="polite">{riders.length ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, riders.length)} of ${riders.length} riders` : '0 riders'}</span><div><button type="button" disabled={page === 1 || !riders.length} onClick={() => setPosition({ scope, page: page - 1 })}><Icon name="chevron" size={15} className="adr-previous" />Previous</button><span className="adr-page-number" aria-label={`Page ${page} of ${pageCount}`}>{page} / {pageCount}</span><button type="button" disabled={page === pageCount || !riders.length} onClick={() => setPosition({ scope, page: page + 1 })}>Next<Icon name="chevron" size={15} /></button></div></footer>
  </Panel>
  {selected && <Dialog title="Rider details" className="adr-details-dialog" onClose={() => setSelectedId(null)}><div className="admin-dialog-body"><div className="adr-profile"><Avatar name={selected.name} /><div><h3>{selected.name}</h3><small>{selected.id}</small></div><StatusBadge status={selected.status} /></div><dl className="adr-details">
    <div><dt>Branch</dt><dd>{branchName(selected.branchId)}</dd></div><div><dt>Phone</dt><dd><a href={`tel:${selected.phone.replace(/[^+\d]/g, '')}`}>{selected.phone}</a></dd></div>
    <div><dt>Active workload</dt><dd>{tasks.length} / {selected.capacity} tasks</dd></div><div><dt>Remaining capacity</dt><dd>{selected.status === 'Off duty' ? 'Off duty' : `${Math.max(0, selected.capacity - tasks.length)} tasks`}</dd></div>
    <div><dt>Scheduled</dt><dd>{tasks.filter(task => task.status === 'Scheduled').length} tasks</dd></div><div><dt>On route</dt><dd>{tasks.filter(task => task.status === 'On route').length} tasks</dd></div>
  </dl><div className="admin-form-actions"><Button variant="secondary" onClick={() => setSelectedId(null)}>Close</Button></div></div></Dialog>}
  </>
}
