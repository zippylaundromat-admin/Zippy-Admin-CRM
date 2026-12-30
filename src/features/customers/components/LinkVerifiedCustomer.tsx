import { useEffect, useState } from 'react'
import { linkVerifiedCustomer } from '../data/customersRepository'

export function LinkVerifiedCustomer({ branches, onLinked, admin = false }: {
  branches: { id: string; name: string }[]
  onLinked: (id: string, branchId: string) => Promise<void> | void
  admin?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [branchId, setBranchId] = useState(branches[0]?.id ?? '')
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!branches.some(branch => branch.id === branchId)) setBranchId(branches[0]?.id ?? '')
  }, [branches, branchId])
  if (!branches.length) return null
  async function submit() {
    if (busy || !branchId) return
    setBusy(true); setError('')
    try {
      const id = await linkVerifiedCustomer(branchId, phone)
      await onLinked(id, branchId)
      setPhone(''); setOpen(false)
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Unable to link this verified customer.')
    } finally { setBusy(false) }
  }
  return <div style={{ width: '100%', minWidth: 0 }}>
    <button type="button" className={admin ? 'admin-text-button' : 'crm-text-button'} onClick={() => { setOpen(value => !value); setError('') }}>
      {open ? 'Cancel customer link' : 'Link verified OTP customer'}
    </button>
    {open && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'end', marginTop: 10 }}>
      {branches.length > 1 && <label>Branch<select value={branchId} onChange={event => setBranchId(event.target.value)}>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select></label>}
      <label>Verified mobile<input type="tel" inputMode="tel" autoComplete="tel" value={phone} onChange={event => setPhone(event.target.value)} placeholder="10-digit mobile number" /></label>
      <button type="button" className={admin ? 'admin-text-button' : 'crm-button'} disabled={busy} onClick={() => void submit()}>{busy ? 'Linking…' : 'Link customer'}</button>
      {error && <p role="alert" style={{ flexBasis: '100%', margin: 0 }}>{error}</p>}
    </div>}
  </div>
}
