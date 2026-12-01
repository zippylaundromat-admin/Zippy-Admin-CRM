import type { AdminBranch, AdminCustomer } from '@/types/admin'
export interface CrmAddress { id: string; label: string; recipient: string; phone: string; street: string; locality: string; city: string; pincode: string; landmark: string }
export const serviceAreas: Record<string, { areas: string[]; postcodes: string[] }> = {
  'BR-001': { areas: ['Indiranagar', 'Domlur', 'Ulsoor'], postcodes: ['560038', '560071', '560008'] },
  'BR-002': { areas: ['Koramangala', 'HSR Layout', 'Domlur'], postcodes: ['560034', '560095', '560102', '560071'] },
  'BR-003': { areas: ['Bandra West', 'Khar', 'Santacruz'], postcodes: ['400050', '400052', '400054'] },
  'BR-004': { areas: ['Koregaon Park', 'Kalyani Nagar'], postcodes: ['411001', '411006'] },
  'BR-005': { areas: ['Whitefield', 'Brookefield', 'Marathahalli'], postcodes: ['560066', '560037', '560048'] },
}
const normalize = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]/g, '').replace('bangalore', 'bengaluru')
export function addressText(address: CrmAddress) { return [address.street, address.locality, address.city, address.pincode, address.landmark ? `Landmark: ${address.landmark}` : ''].filter(Boolean).join(', ') }
export function coverageError(branch: AdminBranch | undefined, address: CrmAddress) {
  if (!branch || branch.status !== 'Active') return 'Choose an active processing branch.'
  const coverage = serviceAreas[branch.id]
  if (!coverage) return 'Service coverage is not configured for this branch.'
  if (!address.city || normalize(address.city) !== normalize(branch.city)) return `Choose an address in ${branch.city} or change the processing branch.`
  if (!coverage.postcodes.includes(address.pincode) && !coverage.areas.some(area => normalize(area) === normalize(address.locality))) return `Outside ${branch.name} coverage. Check locality/postcode, choose another address or use branch drop-off.`
  return null
}
export function legacyAddress(customer: AdminCustomer): CrmAddress {
  const text = customer.address
  const areas = Object.values(serviceAreas).flatMap(area => area.areas)
  const city = /Bengaluru|Bangalore|Mumbai|Pune/i.exec(text)?.[0] ?? ''
  const street = city ? text.replace(city, '').replace(/\b\d{6}\b/, '').replace(/[,\s]+$/, '').trim() : text
  return { id: `primary-${customer.id}`, label: 'Primary', recipient: customer.name, phone: customer.phone, street, locality: areas.find(area => text.toLowerCase().includes(area.toLowerCase())) ?? '', city, pincode: /\b\d{6}\b/.exec(text)?.[0] ?? '', landmark: '' }
}
