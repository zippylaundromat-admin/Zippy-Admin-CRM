import { seedOperations } from '@/features/operations/data/seedOperations'
import {
  applyOperation,
  type Operation,
} from '@/features/operations/utils/commands'
import { orderDue } from '@/features/orders/utils/orderPricing'
import { useState, useRef, type ReactNode, type SetStateAction } from 'react'
import { AdminContext } from './AdminContext'
import type {
  AdminBranch,
  AdminCustomer,
  AdminState,
  CatalogueItem,
} from '@/types/admin'
import { seedBranches } from '@/features/branches/data/seedBranches'
import { seedCustomers } from '@/features/customers/data/seedCustomers'
import { seedCatalogue } from '@/features/catalogue/data/seedCatalogue'
import { createSeedOrders } from '@/features/dashboard/data/seedOrders'
import { makeId } from '@/utils/date'
function initialState(cleanLabels = false): AdminState {
  const operations = seedOperations(
    createSeedOrders(),
    seedCustomers,
    seedBranches,
    seedCatalogue,
  )
  const orders = operations.orders
  return {
    ...operations,
    branches: seedBranches.map((row) => ({ ...row, email: cleanLabels ? row.email.replace(/\.demo$/i, '.example') : row.email })),
    customers: seedCustomers.map((row) => ({ ...row, email: cleanLabels ? row.email.replace(/\.demo$/i, '.example') : row.email })),
    catalogue: seedCatalogue.map((row) => ({ ...row })),
    orders,
    profileName: 'Nishant ingle',
    notices: orders
      .filter((order) => order.status === 'Ready' || order.status === 'Pending')
      .slice(0, 5)
      .map((order, index) => ({
        id: `NT-${index}`,
        title:
          order.status === 'Ready'
            ? 'An order is ready for its next step'
            : 'A new order needs your attention',
        detail: `${order.id} · ${order.serviceName}`,
        branchId: order.branchId,
        orderId: order.id,
        read: false,
        createdAt: order.createdAt,
      })),
    tasks: [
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
export function AdminProvider({ children, cleanLabels = false }: { children: ReactNode; cleanLabels?: boolean }) {
  const [state, setReactState] = useState(() => initialState(cleanLabels))
  const stateRef = useRef(state)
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
  const [branchId, setBranchId] = useState('all')
  const [message, notify] = useState('')
  const [orderId, openOrder] = useState<string | null>(null)
  function operate(action: Operation) {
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
  function notice(title: string, detail: string, branch: string) {
    return {
      id: makeId('NT'),
      title,
      detail,
      branchId: branch,
      orderId: '',
      read: false,
      createdAt: new Date().toISOString(),
    }
  }
  function saveBranch(value: AdminBranch) {
    if (
      stateRef.current.branches.some(
        (row) =>
          row.id !== value.id &&
          row.code.toLowerCase() === value.code.toLowerCase(),
      )
    )
      return 'A branch already uses this code. Choose a unique code.'
    const existing = stateRef.current.branches.some(
      (row) => row.id === value.id,
    )
    setState((previous) => ({
      ...previous,
      branches: existing
        ? previous.branches.map((row) => (row.id === value.id ? value : row))
        : [...previous.branches, value],
      notices: [
        notice(
          existing ? 'Branch updated' : 'New branch added',
          value.name,
          value.id,
        ),
        ...previous.notices,
      ].slice(0, 30),
    }))
    notify(
      `${value.name} ${existing ? 'updated' : 'added'} to the demo workspace.`,
    )
    return null
  }
  function saveCustomer(input: AdminCustomer) {
    const value = {
      ...input,
      wallet:
        stateRef.current.customers.find((row) => row.id === input.id)?.wallet ??
        0,
    }
    if (
      stateRef.current.customers.some(
        (row) =>
          row.id !== value.id &&
          (row.phone === value.phone ||
            row.email.toLowerCase() === value.email.toLowerCase()),
      )
    )
      return 'A customer with this email or mobile number already exists.'
    const existing = stateRef.current.customers.some(
      (row) => row.id === value.id,
    )
    setState((previous) => ({
      ...previous,
      customers: existing
        ? previous.customers.map((row) => (row.id === value.id ? value : row))
        : [value, ...previous.customers],
    }))
    notify(
      `${value.name} ${existing ? 'updated' : 'added'}. Changes are local to this demo.`,
    )
    return null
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
  function removeRecord(kind: 'branch' | 'product', id: string) {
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
      if (branch.status === 'Active') return 'Deactivate this branch before deleting it.'
      const linked = [current.orders, current.customers, current.payments, current.refunds, current.ledger, current.agents, current.deliveries]
      if (linked.some(rows => rows.some(row => row.branchId === id)))
        return 'This branch has linked records. Keep it inactive to preserve its history.'
      setState(previous => ({ ...previous, branches: previous.branches.filter(row => row.id !== id), notices: previous.notices.filter(row => row.branchId !== id), tasks: previous.tasks.filter(row => row.branchId !== id) }))
      if (branchId === id) setBranchId('all')
      notify(`${branch.name} deleted.`)
    }
    return null
  }
  return (
    <AdminContext.Provider
      value={{
        state,
        branchId,
        setBranchId,
        message,
        notify,
        dismissMessage: () => notify(''),
        orderId,
        openOrder,
        closeOrder: () => openOrder(null),
        removeRecord,
        saveBranch,
        saveCustomer,
        saveItem,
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
          setState(initialState(cleanLabels))
          setBranchId('all')
          openOrder(null)
          notify('Demo workspace reset to its original sample records.')
        },
      }}
    >
      {children}
    </AdminContext.Provider>
  )
}
