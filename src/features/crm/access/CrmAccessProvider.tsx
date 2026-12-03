import { readCrmProfile, saveCrmProfile } from './profileSession'
import { useState, type ReactNode } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { readDemoSession } from '@/features/auth/utils/demoSession'
import { AdminContext, useAdmin, type AdminStore } from '@/features/admin/context/AdminContext'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { CrmAccessContext, demoProfiles, useCrmAccess, type ProfileKey } from './CrmAccessContext'
export function CrmAccessProvider({ children }: { children: ReactNode }) {
  const raw = useAdmin(), [profile, updateProfile] = useState<ProfileKey>(readCrmProfile)
  const setProfile = (next: ProfileKey) => { if (!Object.hasOwn(demoProfiles, next)) return; saveCrmProfile(next); updateProfile(next) }
  const config = demoProfiles[profile], canBranch = (id: string) => (config.branches as readonly string[]).includes(id), can = (module: string, action: 'view' | 'manage' | 'approve' = 'view') => (config[action] as readonly string[]).includes(module)
  const denied = 'Your workspace role or assigned branches do not allow this action.'
  const customers = raw.state.customers.filter(row => canBranch(row.branchId))
  const state = { ...raw.state, branches: raw.state.branches.filter(row => canBranch(row.id)), customers: customers.map(row => ({ ...row, wallet: raw.state.ledger.filter(entry => entry.customerId === row.id && canBranch(entry.branchId)).reduce((sum, entry) => sum + entry.amount, 0) })), orders: raw.state.orders.filter(row => canBranch(row.branchId)), payments: raw.state.payments.filter(row => canBranch(row.branchId)), refunds: raw.state.refunds.filter(row => canBranch(row.branchId)), ledger: raw.state.ledger.filter(row => canBranch(row.branchId) && customers.some(customer => customer.id === row.customerId)), agents: raw.state.agents.filter(row => canBranch(row.branchId)), deliveries: raw.state.deliveries.filter(row => canBranch(row.branchId)), notices: raw.state.notices.filter(row => canBranch(row.branchId)), tasks: raw.state.tasks.filter(row => canBranch(row.branchId)) }
  const guarded: AdminStore = { ...raw, state, branchId: raw.branchId === 'all' || canBranch(raw.branchId) ? raw.branchId : 'all', setBranchId: id => { if (id === 'all' || canBranch(id)) raw.setBranchId(id); else raw.notify(denied) },
    saveBranch: () => denied, saveItem: () => denied, saveProfile: () => raw.notify(denied), resetDemo: () => raw.notify('Reload the workspace to reset local changes.'),
    saveCustomer: input => can('customers', 'manage') && canBranch(input.branchId) && (!raw.state.customers.some(row => row.id === input.id) || state.customers.some(row => row.id === input.id)) ? raw.saveCustomer(input) : denied,
    advanceOrder: id => { if (can('orders', 'manage') && state.orders.some(row => row.id === id)) raw.advanceOrder(id); else raw.notify(denied) },
    collectPayment: id => { if (can('payments', 'manage') && state.orders.some(row => row.id === id)) raw.collectPayment(id); else raw.notify(denied) },
    toggleTask: id => { if (can('tasks', 'manage') && state.tasks.some(row => row.id === id)) raw.toggleTask(id); else raw.notify(denied) },
    readNotice: id => { if (state.notices.some(row => row.id === id)) raw.readNotice(id) }, readAll: () => state.notices.forEach(row => raw.readNotice(row.id)),
    operate: action => {
      let module = '', branch = '', allowed = true
      if (action.type === 'branchPaymentPolicy') allowed = false
      else if (action.type === 'createOrder') { module = 'orders'; branch = action.input.branchId; allowed = state.customers.some(row => row.id === action.input.customerId) }
      else if (['advance', 'cancelOrder', 'issueInvoice'].includes(action.type)) { module = action.type === 'issueInvoice' ? 'billing' : 'orders'; branch = state.orders.find(row => row.id === action.id)?.branchId ?? '' }
      else if (action.type === 'payment') { module = 'payments'; const order = state.orders.find(row => row.id === action.orderId); branch = order?.branchId ?? ''; if (action.method === 'Wallet') allowed = action.amount <= (state.customers.find(row => row.id === order?.customerId)?.wallet ?? -1) }
      else if (action.type === 'refund') { module = 'payments'; const payment = state.payments.find(row => row.id === action.paymentId); branch = payment?.branchId ?? ''; allowed = action.destination !== 'Wallet' || state.customers.some(row => row.id === payment?.customerId) }
      else if (action.type === 'topup' || action.type === 'adjustWallet') { module = 'wallet'; branch = action.branchId; allowed = state.customers.some(row => row.id === action.customerId); if (action.type === 'adjustWallet' && action.amount < 0) allowed = allowed && -action.amount <= (state.customers.find(row => row.id === action.customerId)?.wallet ?? -1) }
      else if (action.type === 'assign') { module = 'delivery'; branch = state.orders.find(row => row.id === action.orderId)?.branchId ?? ''; allowed = state.agents.some(row => row.id === action.agentId && row.branchId === branch) }
      else if (action.type === 'reassign') { module = 'delivery'; branch = state.deliveries.find(row => row.id === action.id)?.branchId ?? ''; allowed = state.agents.some(row => row.id === action.agentId && row.branchId === branch) }
      else if (action.type === 'deliveryAction' || action.type === 'customerHandover' || action.type === 'crmCustomerHandover') { module = 'delivery'; branch = state.deliveries.find(row => row.id === action.id)?.branchId ?? '' }
      if (!allowed || !can(module, 'manage') || !canBranch(branch)) return { error: denied, id: '' }
      if (action.type === 'payment' && action.amount > orderDue(state.orders.find(row => row.id === action.orderId)!)) return { error: 'The payment exceeds the current order balance.', id: '' }
      return raw.operate(action)
    },
  }
  if (readDemoSession() !== 'crm') return <Navigate to="/login" replace />
  return <CrmAccessContext.Provider value={{ profile, setProfile, can, canBranch }}><AdminContext.Provider value={guarded}>{children}</AdminContext.Provider></CrmAccessContext.Provider>
}
export function CrmRouteGuard({ children }: { children: ReactNode }) {
  const access = useCrmAccess(), location = useLocation(), parts = location.pathname.split('/').filter(Boolean), module = parts[1] ?? 'dashboard'
  if (!access.can(module) || (module === 'orders' && parts[2] === 'new' && !access.can('orders', 'manage'))) return <section className="crm-access-denied"><h2>This view is outside your workspace role.</h2><p>Choose an authorised workspace profile from the workspace profile menu, or return to the overview.</p><Link className="crm-button" to="/crm/dashboard">Back to CRM overview</Link></section>
  return children
}
