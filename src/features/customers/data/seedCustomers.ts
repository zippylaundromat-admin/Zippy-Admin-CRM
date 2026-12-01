import type { AdminCustomer } from '@/types/admin'
const people = [
  ['Aarav Sharma', 'aarav.sharma', 'BR-001', 'VIP'],
  ['Meera Iyer', 'meera.iyer', 'BR-002', 'Regular'],
  ['Kabir Kapoor', 'kabir.kapoor', 'BR-003', 'Regular'],
  ['Diya Shah', 'diya.shah', 'BR-004', 'VIP'],
  ['Vikram Rao', 'vikram.rao', 'BR-001', 'Corporate'],
  ['Anika Patel', 'anika.patel', 'BR-002', 'VIP'],
  ['Riya Menon', 'riya.menon', 'BR-003', 'Regular'],
  ['Aditya Joshi', 'aditya.joshi', 'BR-004', 'Corporate'],
  ['Ishaan Reddy', 'ishaan.reddy', 'BR-001', 'Regular'],
  ['Tara Singh', 'tara.singh', 'BR-002', 'Regular'],
  ['Nikhil Jain', 'nikhil.jain', 'BR-003', 'VIP'],
  ['Sana Khan', 'sana.khan', 'BR-004', 'Regular'],
] as const
export const seedCustomers: AdminCustomer[] = people.map(
  ([name, username, branchId, segment], index): AdminCustomer => ({
    id: `CU-${String(index + 1).padStart(3, '0')}`,
    name,
    email: `${username}@example.com`,
    phone: `9876543${String(100 + index)}`,
    branchId,
    address: `${12 + index}, Garden Residency, ${branchId === 'BR-003' ? 'Mumbai' : branchId === 'BR-004' ? 'Pune' : 'Bengaluru'}`,
    segment,
    status: index === 9 ? 'Inactive' : 'Active',
    joinedOn: `2026-0${(index % 8) + 1}-${String(10 + index).padStart(2, '0')}`,
    notes:
      segment === 'Corporate'
        ? 'Monthly billing preference. Confirm garment counts at collection.'
        : segment === 'VIP'
          ? 'Prefers fragrance-free care and careful garment packaging.'
          : '',
    wallet: index % 3 === 0 ? 250 + index * 50 : 0,
  }),
)
