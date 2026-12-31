import { getSupabaseClient } from '@/lib/supabase/client'
import type { AdminCustomer } from '@/types/admin'

type Row = Record<string, unknown>
const text = (value: unknown) => typeof value === 'string' ? value : ''
const records = (value: unknown): Row[] => Array.isArray(value) ? value as Row[] : []
const segment = (value: unknown): AdminCustomer['segment'] => value === 'vip' ? 'VIP' : value === 'corporate' ? 'Corporate' : 'Regular'
function mapCustomer(row: Row): AdminCustomer {
  const branchAccounts = records(row['branches']).map(account => ({
    branchId: text(account['branch_id']), segment: segment(account['segment']),
    status: (account['status'] === 'active' ? 'Active' : 'Inactive') as AdminCustomer['status'],
    joinedOn: text(account['joined_on']), notes: text(account['notes']), wallet: Number(account['wallet_paise'] ?? 0) / 100,
    orderCount: Number(account['order_count'] ?? 0), outstanding: Number(account['outstanding_paise'] ?? 0) / 100,
  }))
  const addresses = records(row['addresses']).map(address => ({
    id: text(address['id']), label: text(address['label']), recipient: text(address['recipient']), phone: text(address['phone']).replace(/^\+91/, ''),
    street: text(address['street']), locality: text(address['locality']), city: text(address['city']), state: text(address['state']),
    pincode: text(address['pincode']), landmark: text(address['landmark']), isDefault: address['is_default'] === true,
  }))
  const primary = branchAccounts[0], address = addresses.find(row => row.isDefault) ?? addresses[0]
  return { id: text(row['id']), remote: true, branchAccounts, addresses,
    name: text(row['full_name']), email: text(row['email']), phone: text(row['phone_e164']).replace(/^\+91/, ''), phoneE164: text(row['phone_e164']),
    branchId: primary?.branchId ?? '', segment: primary?.segment ?? 'Regular',
    status: row['status'] === 'active' && (!primary || primary.status === 'Active') ? 'Active' : 'Inactive',
    profileActive: row['status'] === 'active', joinedOn: primary?.joinedOn ?? text(row['created_at']).slice(0, 10), notes: primary?.notes ?? '',
    address: address ? [address.street, address.locality, address.city, address.state, address.pincode].filter(Boolean).join(', ') : '',
    wallet: branchAccounts.reduce((sum, account) => sum + account.wallet, 0),
    orderCount: branchAccounts.reduce((sum, account) => sum + account.orderCount, 0),
    outstanding: branchAccounts.reduce((sum, account) => sum + account.outstanding, 0),
  }
}
/** One profile per row; branch scope changes relationship fields, never identity. */
export function scopeCustomers(customers: AdminCustomer[], branchId: string, allowed?: (id: string) => boolean): AdminCustomer[] {
  return customers.flatMap(customer => {
    if (!customer.remote) return branchId === 'all' || customer.branchId === branchId ? [customer] : []
    const accounts = (customer.branchAccounts ?? []).filter(account => (branchId === 'all' || account.branchId === branchId) && (!allowed || allowed(account.branchId)))
    if (!accounts.length && (allowed || branchId !== 'all' || customer.branchAccounts?.length)) return []
    const primary = accounts[0]
    return [{ ...customer, branchAccounts: accounts, branchId: primary?.branchId ?? '', segment: primary?.segment ?? 'Regular',
      status: customer.profileActive && (!primary || primary.status === 'Active') ? 'Active' as const : 'Inactive' as const,
      joinedOn: primary?.joinedOn ?? customer.joinedOn, notes: primary?.notes ?? '',
      wallet: accounts.reduce((sum, account) => sum + account.wallet, 0),
      orderCount: accounts.reduce((sum, account) => sum + account.orderCount, 0),
      outstanding: accounts.reduce((sum, account) => sum + account.outstanding, 0) }]
  })
}
export async function saveAdminCustomer(input: {
  id?: string; name: string; phone: string; email: string; branch_id: string;
  segment: AdminCustomer['segment']; status: AdminCustomer['status']; notes: string;
  address_changed: boolean;
  address: { id?: string; street: string; locality: string; city: string; state: string; pincode: string }
}): Promise<string> {
  const { data, error } = await getSupabaseClient().rpc('admin_save_customer', { p_input: input })
  if (error) throw error
  if (typeof data !== 'string') throw new Error('Customer save returned an invalid response.')
  return data
}
export async function linkVerifiedCustomer(branchId: string, phone: string): Promise<string> {
  const digits = phone.replace(/\D/g, '')
  const mobile = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits
  if (!/^[6-9]\d{9}$/.test(mobile)) throw new Error('Enter a valid 10-digit mobile number.')
  const { data, error } = await getSupabaseClient().rpc('workspace_link_verified_customer', {
    p_branch: branchId, p_phone: `+91${mobile}`,
  })
  if (error) throw error
  if (typeof data !== 'string') throw new Error('Customer link was not confirmed. Refresh and retry.')
  return data
}
export async function softDeleteAdminCustomer(customerId: string, confirmation: string): Promise<void> {
  const { error } = await getSupabaseClient().rpc('admin_soft_delete_customer', {
    p_customer_id: customerId, p_confirmation: confirmation,
  })
  if (error) throw error
}
export async function readWorkspaceCustomers(workspace: 'admin' | 'crm'): Promise<AdminCustomer[]> {
  const client = getSupabaseClient(), { data: auth, error: authError } = await client.auth.getSession()
  if (authError) throw authError
  if (!auth.session) return []
  const customers = new Map<string, AdminCustomer>()
  let beforeAt: string | null = null, beforeId: string | null = null
  for (;;) {
    const { data, error } = await client.rpc('workspace_customers', { p_workspace: workspace, p_before_at: beforeAt, p_before_id: beforeId })
    if (error) throw new Error('Unable to load Supabase customers. Check workspace access and retry.')
    if (!Array.isArray(data)) throw new Error('Invalid Supabase customer response.')
    const page = records(data)
    for (const row of page) { const customer = mapCustomer(row); customers.set(customer.id, customer) }
    if (page.length < 200) break
    const last = page[page.length - 1]!, nextAt = text(last['created_at']), nextId = text(last['id'])
    if (!nextAt || !nextId || (nextAt === beforeAt && nextId === beforeId)) throw new Error('Invalid customer pagination cursor.')
    beforeAt = nextAt; beforeId = nextId
  }
  const { data: current, error } = await client.auth.getSession()
  if (error || current.session?.user.id !== auth.session.user.id) throw new Error('Workspace session changed. Refresh customers.')
  return [...customers.values()]
}
