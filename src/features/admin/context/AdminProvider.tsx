import { readWorkspaceCustomers, scopeCustomers } from '@/features/customers/data/customersRepository'
import { readCrmOrderProgress, readWorkspaceOrders } from '@/features/orders/data/ordersRepository'
import { readDeliveryWorkspace } from '@/features/delivery/data/deliveryRepository'
import { getSupabaseClient } from '@/lib/supabase/client'
import { seedOperations } from '@/features/operations/data/seedOperations'
import {
  applyOperation,
  type Operation,
} from '@/features/operations/utils/commands'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { useCallback, useEffect, useState, useRef, type ReactNode, type SetStateAction } from 'react'
import { AdminContext } from './AdminContext'
import type {
  AdminBranch,
  AdminCustomer,
  AdminState,
  CatalogueItem,
} from '@/types/admin'
import { seedBranches } from '@/features/branches/data/seedBranches'
import { readBranches, persistBranch, deleteBranch, branchProblem } from '@/features/branches/data/branchesRepository'
import { seedCustomers } from '@/features/customers/data/seedCustomers'
import { seedCatalogue } from '@/features/catalogue/data/seedCatalogue'
import { createSeedOrders } from '@/features/dashboard/data/seedOrders'
import { makeId } from '@/utils/date'
function initialState(cleanLabels = false, profileName?: string): AdminState {
  const operations = seedOperations(
    createSeedOrders(),
    seedCustomers,
    seedBranches,
    seedCatalogue,
  )
  const orders: AdminState['orders'] = []
  return {
    ...operations,
    branches: [],
    customers: [],
    catalogue: cleanLabels ? [] : seedCatalogue.map((row) => ({ ...row })),
    orders,
    payments: cleanLabels ? [] : operations.payments,
    refunds: cleanLabels ? [] : operations.refunds,
    ledger: cleanLabels ? [] : operations.ledger,
    agents: cleanLabels ? [] : operations.agents,
    deliveries: cleanLabels ? [] : operations.deliveries,
    profileName: profileName ?? 'Nishant ingle',
    notices: cleanLabels ? [] : orders
      .filter((order) => order.status === 'Ready' || order.status === 'Pending')
      .slice(0, 5)
      .map((order, index) => ({
        id: `NT-${index}`,
        title: order.status === 'Ready' ? 'An order is ready for its next step' : 'A new order needs your attention',
        detail: `${order.id} · ${order.serviceName}`,
        branchId: order.branchId,
        orderId: order.id,
        read: false,
        createdAt: order.createdAt,
      })),
    tasks: cleanLabels ? [] : [
      {
        id: 'TK-1',
        branchId: 'BR-001',
        title: 'Confirm tomorrow’s pickup roster',
        detail: 'Indiranagar · Operations',
        done: false,
      },
      {
        id: 'TK-2',
        branchId: 'BR-002',
        title: 'Review franchise royalty summary',
        detail: 'Koramangala · Franchise follow-up',
        done: false,
      },
      {
        id: 'TK-3',
        branchId: 'BR-003',
        title: 'Check packaging stock with Rohan',
        detail: 'Bandra West · Branch check-in',
        done: false,
      },
      {
        id: 'TK-4',
        branchId: 'BR-004',
        title: 'Review the weekly quality checklist',
        detail: 'Koregaon Park · Quality',
        done: true,
      },
    ],
  }
}
export function AdminProvider({ children, cleanLabels = false, allowedBranchIds = null, profileName }: { children: ReactNode; cleanLabels?: boolean; allowedBranchIds?: string[] | null; profileName?: string }) {
  const [state, setReactState] = useState(() => initialState(cleanLabels, profileName))
  const stateRef = useRef(state)
  const hydrateCatalogue = useCallback((catalogue: CatalogueItem[]) => {
    // Server hydration updates command inputs without repricing historical snapshots
    // or producing an audit event for a read.
    if (stateRef.current.catalogue === catalogue) return
    const next = { ...stateRef.current, catalogue }
    stateRef.current = next
    setReactState(next)
  }, [])
  function setState(update: SetStateAction<AdminState>) {
    const next =
      typeof update === 'function' ? update(stateRef.current) : update
    const previous = stateRef.current
    stateRef.current = next
    setReactState(next)
    const keys = (Object.keys(next) as (keyof AdminState)[]).filter((key) => next[key] !== previous[key])
    if (keys.length) {
      const snapshot = (source: AdminState, other: AdminState) => Object.fromEntries(keys.map((key) => {
        const value = source[key]
        if (!Array.isArray(value)) return [key, value]
        const otherRows = other[key] as { id: string }[]
        return [key, (value as { id: string }[]).filter((row) => JSON.stringify(row) !== JSON.stringify(otherRows.find((old) => old.id === row.id))).slice(0, 12)]
      }))
      const after = snapshot(next, previous), before = snapshot(previous, next)
      const changedRows = Object.values(after).flatMap((value) => Array.isArray(value) ? value as { id: string; branchId?: string }[] : [])
      const branches = [...new Set(changedRows.map((row) => row.branchId).filter((value): value is string => !!value))]
      const auditBranch = branches.length === 1 ? branches[0]! : 'all'
      window.dispatchEvent(new CustomEvent('zippy:admin-audit', { detail: { id: makeId('AU'), at: new Date().toISOString(), actor: previous.profileName, module: String(keys[0]), action: `Updated ${keys.join(', ')}`, entityId: changedRows[0]?.id ?? 'workspace', branchId: auditBranch, before: JSON.stringify(before, null, 2), after: JSON.stringify(after, null, 2) } }))
    }
  }
  const [branchId, setBranchId] = useState(() => allowedBranchIds?.[0] ?? 'all')
  const allowedBranchKey = allowedBranchIds?.join(',') ?? 'all'
  useEffect(() => {
    if (allowedBranchIds && !allowedBranchIds.includes(branchId)) setBranchId(allowedBranchIds[0] ?? 'all')
  }, [allowedBranchKey, branchId])
  const [message, notify] = useState('')
  const [orderId, openOrder] = useState<string | null>(null)
  function operate(action: Operation) {
    // Existing demo commands must never pretend to persist a server booking.
    const target = 'orderId' in action ? action.orderId : action.id
    if (action.type === 'createOrder' || stateRef.current.orders.some(order => order.backendId && order.id === target)) {
      return { error: 'This local action cannot save a Supabase booking. No booking was changed.', id: target }
    }
    const result = applyOperation(stateRef.current, action)
    if (!result.error) {
      const order = result.state.orders.find((row) => row.id === result.id)
      const next =
        order && result.state !== stateRef.current
          ? {
              ...result.state,
              notices: [
                {
                  id: makeId('NT'),
                  title: result.message,
                  detail: `${order.id} · ${order.snapshot.customer}`,
                  branchId: order.branchId,
                  orderId: order.id,
                  read: false,
                  createdAt: new Date().toISOString(),
                },
                ...result.state.notices,
              ].slice(0, 30),
            }
          : result.state
      setState(next)
      notify(result.message)
    }
    return { error: result.error, id: result.id }
  }
  const [ordersLoading, setOrdersLoading] = useState(true)
  const [ordersError, setOrdersError] = useState('')
  const [customersError, setCustomersError] = useState('')
  const orderGeneration = useRef(0)
  const orderSessionGeneration = useRef(0)
  const foregroundRefresh = useRef(false)
  const refreshOrders = useCallback(async ({ silent = false, orderIds }: { silent?: boolean; orderIds?: string[] } = {}) => {
    if (!cleanLabels && orderIds?.length && orderIds.every(id => stateRef.current.orders.some(order => order.backendId === id))) {
      const sessionGeneration = orderSessionGeneration.current
      try {
        const changes = new Map((await readCrmOrderProgress(orderIds)).map(order => [order.backendId, order]))
        if (sessionGeneration !== orderSessionGeneration.current) return false
        let changed = false
        const orders = stateRef.current.orders.map(order => {
          const patch = order.backendId ? changes.get(order.backendId) : undefined
          if (!patch || patch.version < (order.version ?? 0) ||
               (patch.version === order.version && patch.processingStatus === order.processingStatus &&
               patch.cancellationReason === order.cancellationReason && patch.rejectionReason === order.rejectionReason && patch.dueDate === order.dueDate)) return order
          changed = true
          return { ...order, ...patch, dueDate: patch.dueDate || order.dueDate }
        })
        if (changed) {
          const next = { ...stateRef.current, orders }
          stateRef.current = next
          setReactState(next)
        }
        return true
      } catch { return false }
    }
    if (silent && foregroundRefresh.current) return false
    const generation = ++orderGeneration.current
    if (!silent) {
      foregroundRefresh.current = true
      setOrdersLoading(true)
    }
    try {
      const [orders, customers] = await Promise.allSettled([readWorkspaceOrders(cleanLabels ? 'admin' : 'crm'), readWorkspaceCustomers(cleanLabels ? 'admin' : 'crm')])
      if (generation !== orderGeneration.current) return false
      const problem = (result: PromiseSettledResult<unknown>, fallback: string) => result.status === 'fulfilled' ? '' : result.reason instanceof Error ? result.reason.message : fallback
      const orderError = problem(orders, 'Unable to load Supabase bookings.')
      const customerError = problem(customers, 'Unable to load Supabase customers.')
      let deliveryError = ''
      let deliveryData = { deliveries: stateRef.current.deliveries, agents: stateRef.current.agents }
      if (cleanLabels) {
        try {
          deliveryData = await readDeliveryWorkspace(orders.status === 'fulfilled' ? orders.value : [])
        } catch (problem) {
          deliveryError = problem instanceof Error ? problem.message : 'Unable to load Supabase delivery assignments.'
          deliveryData = { deliveries: [], agents: [] }
        }
      }
      if (generation !== orderGeneration.current) return false
      const next = {
        ...stateRef.current,
        orders: orders.status === 'fulfilled' ? orders.value.map(order => {
          if (!silent) return order
          const current = stateRef.current.orders.find(row => row.id === order.id)
          if (!current) return order
          if ((current.version ?? 0) > (order.version ?? 0)) return current
          return JSON.stringify(current) === JSON.stringify(order) ? current : order
        }) : silent ? stateRef.current.orders : [],
        customers: customers.status === 'fulfilled' ? customers.value : silent ? stateRef.current.customers : [],
        deliveries: deliveryData.deliveries,
        agents: deliveryData.agents,
        notices: cleanLabels && orders.status === 'fulfilled'
          ? orders.value.flatMap(order => order.history.map(event => ({
              id: event.id,
              title: event.title || (event.eventType ?? 'Activity').replace(/_/g, ' '),
              detail: `${order.orderNumber || order.id} · ${order.snapshot.customer || 'Customer'}`,
              branchId: order.branchId,
              orderId: order.id,
              read: stateRef.current.notices.find(notice => notice.id === event.id)?.read ?? false,
              createdAt: event.at,
            })))
            .filter(notice => !!notice.id && !!notice.createdAt)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .slice(0, 30)
          : stateRef.current.notices,
      }
      stateRef.current = next; setReactState(next); setOrdersError(orderError); setCustomersError(customerError)
      if (!silent && (orderError || customerError || deliveryError)) notify(orderError || customerError || deliveryError)
      return !orderError && !customerError && !deliveryError
    } catch (problem) {
      if (generation !== orderGeneration.current) return false
      if (silent) return false
      const error = problem instanceof Error ? problem.message : 'Unable to load Supabase bookings.'
      const next = { ...stateRef.current, orders: [], customers: [] }
      stateRef.current = next; setReactState(next); setOrdersError(error); setCustomersError(error); notify(error)
      return false
    } finally {
      if (generation === orderGeneration.current && !silent) {
        foregroundRefresh.current = false
        setOrdersLoading(false)
      }
    }
  }, [cleanLabels])
  useEffect(() => {
    let live = true
    let crmAuthUser: string | null | undefined
    const refresh = (silent = false) => { if (live) void refreshOrders({ silent }) }
    const visibility = () => { if (document.visibilityState === 'visible') refresh(!cleanLabels) }
    const initial = setTimeout(() => refresh(), 0)
    const interval = setInterval(visibility, 30000)
    let subscription: { unsubscribe: () => void } | undefined
    try {
      subscription = getSupabaseClient().auth.onAuthStateChange((_event, session) => {
        if (!cleanLabels) {
          const user = session?.user.id ?? null
          if (crmAuthUser === user) return
          crmAuthUser = user
        }
        // Invalidate pending reads before deferring Supabase calls out of the auth callback.
        ++orderGeneration.current
        ++orderSessionGeneration.current
        foregroundRefresh.current = false
        const next = cleanLabels
          ? { ...stateRef.current, orders: [], customers: [], deliveries: [], agents: [] }
          : { ...stateRef.current, orders: [], customers: [] }
        stateRef.current = next; setReactState(next)
        setTimeout(refresh, 0)
      }).data.subscription
    } catch { refresh() }
    document.addEventListener('visibilitychange', visibility)
    const accountChanged = () => refresh()
    window.addEventListener('zippy:crm-accounts-changed', accountChanged)
    return () => { live = false; ++orderGeneration.current; ++orderSessionGeneration.current; foregroundRefresh.current = false; clearTimeout(initial); clearInterval(interval); subscription?.unsubscribe(); document.removeEventListener('visibilitychange', visibility); window.removeEventListener('zippy:crm-accounts-changed', accountChanged) }
  }, [cleanLabels, refreshOrders])
  useEffect(() => {
    const client = getSupabaseClient()
    let active = true
    let timer: number | undefined
    const refresh = () => {
      if (!active) return
      window.clearTimeout(timer)
      timer = window.setTimeout(() => { if (active) void refreshOrders({ silent: true }) }, 150)
    }
    const channel = client.channel(cleanLabels ? 'admin-booking-order-updates' : 'crm-booking-order-updates')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_order_live_updates' }, refresh)
      .subscribe(status => { if (status === 'SUBSCRIBED') refresh() })
    return () => {
      active = false
      window.clearTimeout(timer)
      void client.removeChannel(channel)
    }
  }, [cleanLabels, refreshOrders])
  const [branchesLoading, setBranchesLoading] = useState(true)
  const [branchesError, setBranchesError] = useState('')
  const refreshBranches = useCallback(async () => {
    setBranchesLoading(true)
    try {
      const branches = (await readBranches()).filter(branch => !allowedBranchIds || allowedBranchIds.includes(branch.id))
      const next = { ...stateRef.current, branches }
      stateRef.current = next; setReactState(next); setBranchesError('')
      return true
    } catch (error) { setBranchesError(branchProblem(error)); return false }
    finally { setBranchesLoading(false) }
  }, [allowedBranchKey])
  useEffect(() => {
    const timer = setTimeout(() => void refreshBranches(), 0)
    const refresh = () => { void refreshBranches() }
    window.addEventListener('zippy:crm-accounts-changed', refresh)
    return () => { clearTimeout(timer); window.removeEventListener('zippy:crm-accounts-changed', refresh) }
  }, [refreshBranches])
  async function saveBranch(value: AdminBranch): Promise<string | null> {
    try { await persistBranch(value); await refreshBranches(); notify('Branch saved.'); return null }
    catch (error) { return branchProblem(error) }
  }
  function saveCustomer(input: AdminCustomer) {
    if (input.remote || stateRef.current.customers.some(row => row.id === input.id && row.remote)) return 'This local form cannot update a Supabase customer. No profile was changed.'
    return 'Customer creation requires a server-backed workflow. No local customer was added.'
  }
  function saveItem(value: CatalogueItem) {
    if (
      stateRef.current.catalogue.some(
        (row) =>
          row.id !== value.id &&
          row.code.toLowerCase() === value.code.toLowerCase(),
      )
    )
      return 'This service code is already in use.'
    const existing = stateRef.current.catalogue.some(
      (row) => row.id === value.id,
    )
    setState((previous) => ({
      ...previous,
      catalogue: existing
        ? previous.catalogue.map((row) => (row.id === value.id ? value : row))
        : [...previous.catalogue, value],
    }))
    notify(
      `${value.name} ${existing ? 'updated' : 'added'}. Existing order prices are unchanged.`,
    )
    return null
  }
  async function removeRecord(kind: 'branch' | 'product', id: string): Promise<string | null> {
    if (!cleanLabels) return 'This action is only available in the Admin workspace.'
    const current = stateRef.current
    if (kind === 'product') {
      const item = current.catalogue.find(row => row.id === id)
      if (!item) return 'This product no longer exists.'
      if (item.status === 'Active') return 'Deactivate this product before deleting it.'
      if (current.orders.some(order => order.itemId === id || order.lines.some(line => line.itemId === id)))
        return 'This product is linked to orders. Keep it inactive to preserve order history.'
      setState(previous => ({ ...previous, catalogue: previous.catalogue.filter(row => row.id !== id) }))
      notify(`${item.name} deleted.`)
    } else {
      const branch = current.branches.find(row => row.id === id)
      if (!branch) return 'This branch no longer exists.'
      try { await deleteBranch(branch); await refreshBranches(); if (branchId === id) setBranchId('all'); notify('Branch deleted.'); return null }
      catch (error) { return branchProblem(error) }
    }
    return null
  }
  return (
    <AdminContext.Provider
      value={{
        state: { ...state, customers: scopeCustomers(state.customers, branchId) },
        branchId,
        setBranchId: id => { if (!allowedBranchIds || allowedBranchIds.includes(id)) setBranchId(id) },
        message,
        notify,
        dismissMessage: () => notify(''),
        orderId,
        openOrder,
        closeOrder: () => openOrder(null),
        removeRecord,
        saveBranch,
        branchesLoading, branchesError, refreshBranches,
        ordersLoading, ordersError, refreshOrders, customersError,
        saveCustomer,
        saveItem,
        hydrateCatalogue,
        operate,
        advanceOrder: (id) => {
          const result = operate({ type: 'advance', id })
          if (result.error) notify(result.error)
        },
        collectPayment: (id) => {
          const order = stateRef.current.orders.find((row) => row.id === id)
          if (!order || orderDue(order) <= 0) return
          const result = operate({
            type: 'payment',
            id: makeId('PAY'),
            orderId: id,
            amount: orderDue(order),
            method: 'Cash',
            outcome: 'Succeeded',
            reference: 'Quick demo collection',
          })
          if (result.error) notify(result.error)
        },
        toggleTask: (id) =>
          setState((previous) => ({
            ...previous,
            tasks: previous.tasks.map((task) =>
              task.id === id ? { ...task, done: !task.done } : task,
            ),
          })),
        readNotice: (id) =>
          setState((previous) => ({
            ...previous,
            notices: previous.notices.map((row) =>
              row.id === id ? { ...row, read: true } : row,
            ),
          })),
        readAll: () =>
          setState((previous) => ({
            ...previous,
            notices: previous.notices.map((row) =>
              branchId === 'all' || row.branchId === branchId
                ? { ...row, read: true }
                : row,
            ),
          })),
        saveProfile: (name) => {
          setState((previous) => ({ ...previous, profileName: name }))
          notify('Demo profile updated.')
        },
        resetDemo: () => {
          window.dispatchEvent(new CustomEvent('zippy:management-reset'))
          setState({ ...initialState(cleanLabels, profileName), branches: stateRef.current.branches })
          setBranchId('all')
          openOrder(null)
          void refreshOrders()
          notify('Workspace view reset. Reloading Supabase bookings.')
        },
      }}
    >
      {children}
    </AdminContext.Provider>
  )
}
