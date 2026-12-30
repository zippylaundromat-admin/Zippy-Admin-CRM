import { OperationalSettings, type SettingField } from './OperationalSettings'
import { useAdmin } from '../context/AdminContext'
import type { AdminOrder } from '@/types/admin'
import { orderOrigin, useOperationsRevision, type Rows } from './store'

const number = (key: string, label: string, max = 1000000): SettingField => ({ key, label, type: 'number', min: 0, max, step: 0.01, required: true })
const text = (key: string, label: string): SettingField => ({ key, label, required: true })
const time = (key: string, label: string): SettingField => ({ key, label, type: 'time', required: true })
const options = (items: string[]) => items.map(value => ({ value, label: value }))
export function BranchBookingSettings({ id }: { id: string }) {
  return <OperationalSettings storageKey={`branch:${id}`} title="Booking & coverage" summary={value => `${value['opens']}–${value['closes']} IST · ${(value['days'] as string[]).length} days/week · ${(value['areas'] as Rows).length} service areas · ${(value['slots'] as Rows).length} slots${value['express'] ? ' · Express enabled' : ''}`}  defaults={{ opens: '09:00', closes: '19:00', days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], express: false, expressMinutes: 60, areas: [], holidays: [], slots: [{ start: '09:00', end: '12:00', capacity: 12 }] }} fields={[
    time('opens', 'Opening time · IST'), time('closes', 'Closing time · IST'),
    { key: 'days', label: 'Operating days', type: 'choices', options: options(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']) },
    { key: 'express', label: 'Allow express bookings', type: 'toggle' }, { ...number('expressMinutes', 'Express target · minutes', 240), min: 30, step: 1 },
  ]} groups={[
    { key: 'areas', title: 'Service areas', fields: [text('area', 'Area / locality'), text('postcode', '6-digit postcode')], empty: { area: '', postcode: '' } },
    { key: 'holidays', title: 'Closures', fields: [{ key: 'date', label: 'Closed on', type: 'date', required: true }, text('reason', 'Closure reason')], empty: { date: '', reason: '' } },
    { key: 'slots', title: 'Booking slots', fields: [time('start', 'Starts · IST'), time('end', 'Ends · IST'), { ...number('capacity', 'Order capacity', 500), min: 1, step: 1 }], empty: { start: '09:00', end: '12:00', capacity: 12 } },
  ]} validate={value => {
    if (String(value['opens']) >= String(value['closes'])) return 'Closing time must be later than opening time.'
    if (!(value['days'] as string[]).length) return 'Choose at least one operating day.'
    const areas = value['areas'] as Rows, holidays = value['holidays'] as Rows, slots = value['slots'] as Rows
    if (areas.some(area => !/^\d{6}$/.test(String(area['postcode'])))) return 'Every service area needs a valid 6-digit postcode.'
    if (new Set(areas.map(area => `${String(area['area']).trim().toLowerCase()}:${area['postcode']}`)).size !== areas.length) return 'Remove duplicate service areas.'
    if (new Set(holidays.map(row => row['date'])).size !== holidays.length) return 'Only one closure is allowed per date.'
    if (!slots.length) return 'Add at least one booking slot.'
    const sorted = [...slots].sort((a, b) => String(a['start']).localeCompare(String(b['start'])))
    if (sorted.some((slot, index) => String(slot['start']) >= String(slot['end']) || String(slot['start']) < String(value['opens']) || String(slot['end']) > String(value['closes']) || (index > 0 && String(slot['start']) < String(sorted[index - 1]!['end'])))) return 'Slots must fit opening hours and must not overlap.'
    return null
  }} />
}
export function ProductAvailabilitySettings({ id }: { id: string }) {
  const admin = useAdmin()
  return <OperationalSettings storageKey={`product:${id}`} title="Branch availability & extras" summary={value => `${(value['branches'] as string[]).length} branches · ${(value['packaging'] as Rows).length} packaging options · ${(value['addons'] as Rows).length} add-ons`} defaults={{ branches: admin.state.branches.filter(branch => branch.status === 'Active').map(branch => branch.id), packaging: [], addons: [] }} fields={[
    { key: 'branches', label: 'Available at branches', type: 'choices', options: admin.state.branches.map(branch => ({ value: branch.id, label: branch.name })) },
  ]} groups={[
    { key: 'packaging', title: 'Packaging', fields: [text('name', 'Packaging option'), number('price', 'Charge · INR'), { key: 'required', label: 'Required for this service', type: 'toggle' }], empty: { name: '', price: 0, required: false } },
    { key: 'addons', title: 'Add-ons', fields: [text('name', 'Add-on name'), number('price', 'Charge · INR'), { key: 'active', label: 'Available to customers', type: 'toggle' }], empty: { name: '', price: 0, active: true } },
  ]} validate={value => {
    for (const key of ['packaging', 'addons']) { const names = (value[key] as Rows).map(row => String(row['name']).trim().toLowerCase()); if (names.some(name => !name) || new Set(names).size !== names.length) return 'Extra names must be non-empty and unique within each section.' }
    return null
  }} />
}
export function OfferEligibilitySettings({ id }: { id: string }) {
  const admin = useAdmin()
  return <OperationalSettings storageKey={`offer:${id}`} title="Customer & service eligibility" summary={value => `${(value['services'] as string[]).length} eligible services · ${value['customerLimit']} uses per customer${value['firstOrderOnly'] ? ' · First order only' : ''}`} defaults={{ services: admin.state.catalogue.map(item => item.id), firstOrderOnly: false, customerLimit: 1 }} fields={[
    { key: 'services', label: 'Eligible services', type: 'choices', options: admin.state.catalogue.map(item => ({ value: item.id, label: item.name })) },
    { key: 'firstOrderOnly', label: 'First order only', type: 'toggle' }, { ...number('customerLimit', 'Uses per customer', 1000), min: 1, step: 1 },
  ]} validate={value => (value['services'] as string[]).length ? null : 'Choose at least one eligible service.'} />
}
export function OrderOriginSettings({ order, index }: { order: AdminOrder; index: number }) {
  useOperationsRevision()
  const admin = useAdmin(), origin = orderOrigin(order.id, index, order.status, order)
  const partners = admin.state.agents.filter(agent => agent.branchId === order.branchId)
  return <OperationalSettings storageKey={`origin:${order.id}`} title="Order origin & confirmation" summary={`${origin.source} · ${origin.partner ? `${origin.partner} · ` : ''}${origin.confirmation}`} defaults={{ ...origin }} fields={[
    { key: 'source', label: 'Order source', type: 'select', options: options(['Customer App', 'Partner App', 'Counter']), required: true },
    { key: 'partnerId', label: 'Originating partner', type: 'select', options: [{ value: '', label: 'Not applicable' }, ...(origin.partnerId === 'PARTNER-SAMPLE' ? [{ value: 'PARTNER-SAMPLE', label: origin.partner }] : []), ...partners.map(partner => ({ value: partner.id, label: partner.name }))] },
    { key: 'confirmation', label: 'Confirmation state', type: 'select', options: options(['Unconfirmed', 'Confirmed']), required: true },
  ]} validate={value => {
    if (order.backendId) return 'Supabase booking source and confirmation cannot be changed by local settings.'
    if (value['source'] === 'Partner App' && !value['partnerId']) return 'Select the originating partner.'
    value['partner'] = value['source'] === 'Partner App' ? partners.find(partner => partner.id === value['partnerId'])?.name ?? origin.partner : ''
    if (value['source'] !== 'Partner App') value['partnerId'] = ''
    return null
  }} />
}
