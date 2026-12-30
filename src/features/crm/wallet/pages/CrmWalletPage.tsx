import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useAdmin } from '@/features/admin/context/AdminContext'
import type { AdminCustomer } from '@/types/admin'
import { displayDate, money } from '@/utils/date'
import { getSupabaseClient } from '@/lib/supabase/client'
import { useCrm } from '../../context/CrmContext'
import { useCrmAccess } from '../../access/CrmAccessContext'
import { CrmPanel, CrmTable } from '../../components/CrmPrimitives'
import { Dialog } from '../../components/CrmDialog'
import { matchesSearch, inPeriod } from '../../utils/filters'
import { readCrmWalletEntries, recordCrmWalletChange, type WalletEntry, type WalletHold } from '../data/crmWalletRepository'
import { readableReference } from '../../utils/references'

export function CrmWalletPage() {
  const admin = useAdmin(), crm = useCrm(), access = useCrmAccess()
  const [entries, setEntries] = useState<WalletEntry[]>([]), [loading, setLoading] = useState(true), [error, setError] = useState('')
  const [holds, setHolds] = useState<WalletHold[]>([])
  const [customer, setCustomer] = useState<AdminCustomer | null>(null), [action, setAction] = useState<'topup' | 'credit' | 'debit' | null>(null)
  const [kind, setKind] = useState('all'), [view, setView] = useState<'accounts' | 'ledger'>('accounts')
  const refresh = useCallback(async () => {
    try { const snapshot = await readCrmWalletEntries(); setEntries(snapshot.entries); setHolds(snapshot.holds); setError(''); return true }
    catch (problem) { setEntries([]); setHolds([]); setError(problem instanceof Error ? problem.message : 'Unable to load branch wallets.'); return false }
    finally { setLoading(false) }
  }, [])
  useEffect(() => {
    let active = true
    let timer: number | undefined
    const update = () => { if (active) { window.clearTimeout(timer); timer = window.setTimeout(() => { if (active) void refresh() }, 150) } }
    void refresh()
    const client = getSupabaseClient()
    const channel = client.channel('crm-wallet-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'crm_order_live_updates' }, update)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'customer_balance_entries' }, update)
      .subscribe()
    const interval = window.setInterval(() => { if (document.visibilityState === 'visible') update() }, 30000)
    return () => { active = false; window.clearTimeout(timer); window.clearInterval(interval); void client.removeChannel(channel) }
  }, [refresh])
  const visibleEntries = entries.filter(row => access.canBranch(row.branchId) && access.can('wallet', 'view', row.branchId) && (admin.branchId === 'all' || row.branchId === admin.branchId))
  const balance = (person: AdminCustomer) => {
    const account = visibleEntries.filter(row => row.customerId === person.id && row.branchId === person.branchId)
    const now = Date.now()
    const credits = account.filter(row => row.amount > 0 && (!row.expiresAt || Date.parse(row.expiresAt) > now))
      .reduce((sum, row) => sum + Math.max(0, row.amount + account.filter(debit => debit.sourceEntryId === row.id).reduce((used, debit) => used + debit.amount, 0)), 0)
    const legacyDebits = account.filter(row => row.amount < 0 && !row.sourceEntryId).reduce((sum, row) => sum + row.amount, 0)
    const reserved = holds.filter(row => row.customerId === person.id && row.branchId === person.branchId).reduce((sum, row) => sum + row.amount, 0)
    return Math.max(0, credits + legacyDebits - reserved)
  }
  const accounts = admin.state.customers.filter(row => (admin.branchId === 'all' || row.branchId === admin.branchId) && access.canBranch(row.branchId) && access.can('wallet', 'view', row.branchId) && matchesSearch(crm.search, row.name, row.phone, row.email))
  const movements = visibleEntries.filter(row => (!customer || row.customerId === customer.id && row.branchId === customer.branchId) && inPeriod(row.createdAt, crm.from, crm.date) && (kind === 'all' || kind === 'credits' && row.amount > 0 || kind === 'debits' && row.amount < 0) && matchesSearch(crm.search, row.id, row.orderId ?? '', row.kind, row.note, row.reason, admin.state.customers.find(person => person.id === row.customerId && person.branchId === row.branchId)?.name ?? '')).map(row => ({ ...row, id: readableReference(row.id, 'WL') }))
  const open = (person: AdminCustomer, next: 'topup' | 'credit' | 'debit') => { setCustomer(person); setAction(next) }

  return <>
    <div className="crm-queue-tools"><div className="crm-tabs" role="group" aria-label="Wallet workspace"><button type="button" aria-pressed={view === 'accounts'} onClick={() => setView('accounts')}>Customer wallets</button><button type="button" aria-pressed={view === 'ledger'} onClick={() => setView('ledger')}>Wallet ledger</button></div><button type="button" className="crm-button crm-button-light" disabled={loading} onClick={() => void refresh()}>Refresh</button></div>
    {error && <p className="crm-error" role="alert">{error}</p>}
    {view === 'accounts' ? <CrmPanel title="Customer wallets" subtitle="Available balances include expiry and active order holds. The directory is independent of the date filter."><CrmTable key={`${crm.search}-${admin.branchId}`} rows={accounts} loading={(loading || admin.ordersLoading) && !error} label="CRM wallet accounts" columns={[
      { key: 'name', label: 'Customer', render: row => <span className="crm-cell-stack"><strong>{row.name}</strong><small>{row.phone}</small></span> },
      { key: 'balance', label: 'Available balance', render: row => <strong className="crm-amount">{loading || error ? '—' : money(balance(row))}</strong> },
      { key: 'action', label: 'Actions', render: row => <div className="crm-operation-actions"><button type="button" onClick={() => { setCustomer(row); setAction(null); setView('ledger') }}>Ledger</button>{access.canBranch(row.branchId) && access.can('wallet', 'manage', row.branchId) && <button type="button" onClick={() => open(row, 'topup')}>Cash top-up</button>}{access.canBranch(row.branchId) && access.can('wallet', 'adjust', row.branchId) && <><button type="button" onClick={() => open(row, 'credit')}>Adjust +</button><button type="button" onClick={() => open(row, 'debit')}>Adjust −</button></>}</div> },
    ]} /></CrmPanel> : <CrmPanel title={customer ? `${customer.name} · ledger` : 'Wallet movements'} subtitle="Branch-authorized credits and debits for the selected IST period." action={customer && <button type="button" className="crm-text-button" onClick={() => setCustomer(null)}>All customer ledgers</button>}><div className="crm-queue-tools"><div className="crm-tabs" role="group" aria-label="Wallet movement filter">{['all', 'credits', 'debits'].map(value => <button type="button" key={value} aria-pressed={kind === value} onClick={() => setKind(value)}>{value}</button>)}</div></div><CrmTable key={`${customer?.id ?? 'all'}-${crm.from}-${crm.date}-${crm.search}-${kind}-${admin.branchId}`} rows={movements} loading={loading && !error} label="CRM wallet ledger" columns={[
      { key: 'date', label: 'Date', render: row => displayDate(row.createdAt) },
      { key: 'kind', label: 'Movement', render: row => row.kind },
      { key: 'customer', label: 'Customer', render: row => admin.state.customers.find(person => person.id === row.customerId && person.branchId === row.branchId)?.name ?? 'Customer' },
      { key: 'amount', label: 'Signed amount', render: row => <strong className="crm-amount">{money(row.amount)}</strong> },
      { key: 'note', label: 'Description / reason', render: row => `${row.orderId ? `Order ${admin.state.orders.find(order => order.id === row.orderId)?.orderNumber ?? readableReference(row.orderId, 'ZP')} · ` : ''}${row.note || row.reason || 'Wallet movement'}` },
    ]} /></CrmPanel>}
    {action && customer && <WalletChangeDialog key={`${customer.id}-${action}`} customer={customer} action={action} balance={balance(customer)} onClose={() => setAction(null)} onSaved={async () => { const refreshed = await refresh(); await admin.refreshOrders({ silent: true }); return refreshed }} />}
  </>
}

function WalletChangeDialog({ customer, action, balance, onClose, onSaved }: { customer: AdminCustomer; action: 'topup' | 'credit' | 'debit'; balance: number; onClose: () => void; onSaved: () => Promise<boolean> }) {
  const [requestId] = useState(() => crypto.randomUUID()), [amount, setAmount] = useState(''), [reason, setReason] = useState(''), [saving, setSaving] = useState(false), [saved, setSaved] = useState(false), [error, setError] = useState('')
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving || saved) return
    if (action === 'debit' && Number(amount) > balance) { setError(`Enter no more than the available ${money(balance)}.`); return }
    setSaving(true); setError('')
    try {
      await recordCrmWalletChange({ customerId: customer.id, branchId: customer.branchId, amount: Number(amount), reason, action, requestId })
      setSaved(true)
      await onSaved()
      onClose()
    } catch (problem) { setError(problem instanceof Error ? problem.message : 'Unable to save wallet change. Refresh before retrying.') }
    finally { setSaving(false) }
  }
  return <Dialog title={action === 'topup' ? 'Cash wallet top-up' : 'Adjust customer wallet'} className="crm-dialog" onClose={onClose}><form className="crm-form" onSubmit={event => void submit(event)}><p>{customer.name} · Available {money(balance)}</p><label>Amount (INR)<input type="number" required min="0.01" max={action === 'debit' ? balance : undefined} step="0.01" value={amount} disabled={saving} onChange={event => setAmount(event.target.value)} /></label><label>{action === 'topup' ? 'Cash receipt reference' : 'Adjustment reason'}<textarea required minLength={3} maxLength={500} value={reason} disabled={saving} onChange={event => setReason(event.target.value)} /></label>{error && <p className="crm-error" role="alert">{error}</p>}<div className="crm-dialog-actions"><button type="button" className="crm-button crm-button-light" disabled={saving} onClick={onClose}>Cancel</button><button type="submit" className="crm-button" disabled={saving || saved}>{saving ? 'Saving…' : 'Save'}</button></div></form></Dialog>
}
