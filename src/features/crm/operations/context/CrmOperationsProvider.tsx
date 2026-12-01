import { createContext, useContext, useRef, useState, type ReactNode } from 'react'
import { AdminContext, useAdmin, type AdminStore } from '@/features/admin/context/AdminContext'
import type { Operation } from '@/features/operations/utils/commands'
import type { AdminOrder, PaymentMethod } from '@/types/admin'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { useCrmAccess } from '../../access/CrmAccessContext'
import { addressText, coverageError, legacyAddress, type CrmAddress } from '../../customers/data/serviceAreas'
export interface PickupProof { name: string; dataUrl: string; addedAt: string; width: number; height: number }
export interface RiderReceipt { id: string; orderId: string; routeId: string; riderId: string; amount: number; method: PaymentMethod; reference: string; recordedAt: string; recordedBy: string; reconciledAt?: string; reconciledBy?: string }
interface AddressBook { rows: CrmAddress[]; defaultId: string }
interface State { books: Record<string, AddressBook>; orderAddresses: Record<string, CrmAddress>; proofs: Record<string, PickupProof>; receipts: Record<string, RiderReceipt> }
interface Store extends State {
  addresses: (customerId: string) => AddressBook
  saveAddress: (customerId: string, address: CrmAddress, makeDefault: boolean) => string | null
  defaultAddress: (customerId: string, addressId: string) => string | null
  removeAddress: (customerId: string, addressId: string) => string | null
  collect: (input: { id: string; orderId: string; amount: number; method: PaymentMethod; reference: string; routeId: string }) => { error: string | null; id: string }
  reconcile: (receiptId: string) => string | null
  confirmPickup: (action: Extract<Operation, { type: 'crmCustomerHandover' }>, proof: PickupProof, execute: AdminStore['operate']) => { error: string | null; id: string }
  totals: (order: AdminOrder, routeId?: string) => { paid: number; pending: number; collected: number; reconciled: number }
}
const Context = createContext<Store | null>(null)
export function useCrmOperations() { const value = useContext(Context); if (!value) throw new Error('CRM operations provider is required'); return value }
const normalizeReference = (reference: string) => reference.trim().toLowerCase().replace(/\s+/g, '')
export function CrmOperationsProvider({ children }: { children: ReactNode }) {
  const admin = useAdmin(), access = useCrmAccess()
  const [state, setState] = useState<State>({ books: {}, orderAddresses: {}, proofs: {}, receipts: {} }), ref = useRef(state)
  function save(next: State) { ref.current = next; setState(next) }
  function addresses(customerId: string): AddressBook {
    const saved = ref.current.books[customerId]; if (saved) return saved
    const customer = admin.state.customers.find(row => row.id === customerId)
    const address = customer ? legacyAddress(customer) : undefined
    return { rows: address ? [address] : [], defaultId: address?.id ?? '' }
  }
  function saveAddress(customerId: string, value: CrmAddress, makeDefault: boolean) {
    const customer = admin.state.customers.find(row => row.id === customerId)
    if (!customer || !access.can('customers', 'manage') || !access.canBranch(customer.branchId)) return 'Your role cannot manage these customer addresses.'
    const address = Object.fromEntries(Object.entries(value).map(([key, value]) => [key, value.trim()])) as unknown as CrmAddress
    if (!address.id || address.label.length < 2 || address.label.length > 40 || address.recipient.length < 2 || address.recipient.length > 80 || !/^(?:\+91[ -]?)?[6-9]\d{9}$/.test(address.phone) || address.street.length < 8 || address.street.length > 180 || address.locality.length < 2 || address.locality.length > 80 || address.city.length < 2 || address.city.length > 80 || !/^[1-9]\d{5}$/.test(address.pincode) || address.landmark.length > 100 || addressText(address).length > 300) return 'Enter a label, recipient, Indian mobile, street, locality, city and six-digit postcode (address up to 300 characters).'
    const book = addresses(customerId), rows = book.rows.some(row => row.id === address.id) ? book.rows.map(row => row.id === address.id ? address : row) : [...book.rows, address]
    if (rows.length > 8) return 'Keep up to eight addresses per customer.'
    const defaultId = makeDefault || !book.defaultId ? address.id : book.defaultId
    if (defaultId === address.id) { const error = admin.saveCustomer({ ...customer, address: addressText(address) }); if (error) return error }
    save({ ...ref.current, books: { ...ref.current.books, [customerId]: { rows, defaultId } } })
    return null
  }
  function defaultAddress(customerId: string, addressId: string) {
    const book = addresses(customerId), address = book.rows.find(row => row.id === addressId), customer = admin.state.customers.find(row => row.id === customerId)
    if (!address || !customer) return 'Choose a saved customer address.'
    const error = admin.saveCustomer({ ...customer, address: addressText(address) }); if (error) return error
    save({ ...ref.current, books: { ...ref.current.books, [customerId]: { ...book, defaultId: addressId } } }); return null
  }
  function removeAddress(customerId: string, addressId: string) {
    const book = addresses(customerId)
    if (!access.can('customers', 'manage') || !admin.state.customers.some(customer => customer.id === customerId && access.canBranch(customer.branchId))) return 'Your role cannot remove this address.'
    if (book.defaultId === addressId) return 'Choose another default address before removing this one.'
    save({ ...ref.current, books: { ...ref.current.books, [customerId]: { ...book, rows: book.rows.filter(row => row.id !== addressId) } } }); return null
  }
  const operate: AdminStore['operate'] = action => {
    if (action.type === 'createOrder' && action.input.mode === 'Pickup & delivery') {
      const address = addresses(action.input.customerId).rows.find(row => addressText(row) === action.input.address || (row.id.startsWith('primary-') && row.street === action.input.address))
      if (!address) return { error: 'Select a saved customer address before creating a doorstep order.', id: '' }
      const error = coverageError(admin.state.branches.find(row => row.id === action.input.branchId), address)
      if (error) return { error, id: '' }
      const alreadyCreated = !!ref.current.orderAddresses[action.id] || admin.state.orders.some(order => order.id === action.id)
      const result = admin.operate(action)
      if (!result.error && !alreadyCreated) save({ ...ref.current, orderAddresses: { ...ref.current.orderAddresses, [result.id]: { ...address } } })
      return result
    }
    return admin.operate(action)
  }
  function collect(input: { id: string; orderId: string; amount: number; method: PaymentMethod; reference: string; routeId: string }) {
    const order = admin.state.orders.find(row => row.id === input.orderId), signature = normalizeReference(input.reference)
    if (!order || !access.can('payments', 'manage') || !access.canBranch(order.branchId)) return { error: 'Your role cannot collect this payment.', id: '' }
    if (!signature || input.reference.length > 100) return { error: 'Enter a receipt or transaction reference (up to 100 characters).', id: '' }
    const duplicate = Object.values(ref.current.receipts).find(row => normalizeReference(row.reference) === signature)
      ?? admin.state.payments.find(row => row.status === 'Succeeded' && normalizeReference(row.reference) === signature)
    if (duplicate) return duplicate.method === input.method && duplicate.orderId === input.orderId && duplicate.amount === input.amount && ('routeId' in duplicate ? duplicate.routeId === input.routeId : !input.routeId) ? { error: null, id: duplicate.id } : { error: 'This reference already belongs to another receipt. Review payment history.', id: '' }
    const route = admin.state.deliveries.find(row => row.id === input.routeId && row.orderId === order.id && row.branchId === order.branchId && ['On route', 'Completed'].includes(row.status))
    if (input.routeId && (!route || input.method === 'Wallet')) return { error: 'Select an active/completed route for rider collections. Wallet credit is not a rider collection.', id: '' }
    const existing = ref.current.receipts[input.id]
    if (existing) return { error: 'This receipt has already been saved. Review collection history.', id: '' }
    const result = admin.operate({ type: 'payment', id: input.id, orderId: input.orderId, amount: input.amount, method: input.method, outcome: 'Succeeded', reference: input.reference.trim() })
    if (!result.error) save({ ...ref.current, receipts: { ...ref.current.receipts, [result.id]: { ...input, id: result.id, reference: input.reference.trim(), riderId: route?.agentId ?? '', recordedAt: new Date().toISOString(), recordedBy: admin.state.profileName } } })
    return result
  }
  function reconcile(receiptId: string) {
    const receipt = ref.current.receipts[receiptId], payment = admin.state.payments.find(row => row.id === receiptId)
    if (!receipt || !receipt.routeId || !payment || payment.status !== 'Succeeded' || !access.can('payments', 'manage') || !access.canBranch(payment.branchId)) return 'Choose a successful rider receipt in your branch.'
    if (receipt.reconciledAt) return null
    save({ ...ref.current, receipts: { ...ref.current.receipts, [receiptId]: { ...receipt, reconciledAt: new Date().toISOString(), reconciledBy: admin.state.profileName } } }); admin.notify('Receipt reconciled. No additional payment was created.'); return null
  }
  function confirmPickup(action: Extract<Operation, { type: 'crmCustomerHandover' }>, proof: PickupProof, execute: AdminStore['operate']) {
    const task = admin.state.deliveries.find(row => row.id === action.id)
    if (!task || task.kind !== 'Pickup' || task.handover || !access.can('delivery', 'manage') || !access.canBranch(task.branchId)) return { error: 'This pickup is not available for handover.', id: '' }
    if (!proof.name || proof.name !== action.photo || !/^data:image\/(jpeg|png|webp);base64,/.test(proof.dataUrl) || proof.dataUrl.length > 8 * 1024 * 1024 || proof.width < 1 || proof.height < 1 || !Number.isFinite(Date.parse(proof.addedAt))) return { error: 'Choose a valid pickup photo before handover.', id: '' }
    const result = execute(action)
    if (!result.error) save({ ...ref.current, proofs: { ...ref.current.proofs, [task.id]: { ...proof } } })
    return result
  }
  function totals(order: AdminOrder, routeId?: string) {
    const receipts = Object.values(ref.current.receipts).filter(row => row.orderId === order.id && row.routeId && (!routeId || row.routeId === routeId))
    return { paid: order.paid, pending: orderDue(order), collected: receipts.reduce((sum, row) => sum + row.amount, 0), reconciled: receipts.filter(row => row.reconciledAt).reduce((sum, row) => sum + row.amount, 0) }
  }
  const saveCustomer: AdminStore['saveCustomer'] = customer => {
    const previous = admin.state.customers.find(row => row.id === customer.id), book = ref.current.books[customer.id]
    const error = admin.saveCustomer(customer); if (error) return error
    if (book && previous?.address !== customer.address) {
      const parsed = legacyAddress(customer)
      save({ ...ref.current, books: { ...ref.current.books, [customer.id]: { ...book, rows: book.rows.map(address => address.id === book.defaultId ? { ...parsed, id: address.id, label: address.label, recipient: address.recipient, phone: address.phone } : address) } } })
    }
    return null
  }
  return <Context.Provider value={{ ...state, addresses, saveAddress, defaultAddress, removeAddress, collect, reconcile, confirmPickup, totals }}><AdminContext.Provider value={{ ...admin, operate, saveCustomer }}>{children}</AdminContext.Provider></Context.Provider>
}
