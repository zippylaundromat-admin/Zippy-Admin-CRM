import { useEffect, useRef, useState } from 'react'
import type { PickupProof } from '../operations/context/CrmOperationsProvider'
import '../styles/crm-operations-cards.css'
export function CrmPickupProofInput({ proof, onChange }: { proof: PickupProof | null; onChange: (proof: PickupProof | null) => void }) {
  const [error, setError] = useState(''), [loading, setLoading] = useState(false), version = useRef(0)
  useEffect(() => () => { version.current++ }, [])
  async function select(file: File | undefined) {
    const request = ++version.current; onChange(null); setError(''); setLoading(false)
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || !file.size || file.size > 5 * 1024 * 1024) { setError('Choose a JPG, PNG or WebP photo up to 5 MB.'); return }
    setLoading(true)
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error()); reader.onerror = () => reject(new Error()); reader.readAsDataURL(file) })
      const image = await new Promise<HTMLImageElement>((resolve, reject) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = () => reject(new Error()); image.src = dataUrl })
      if (request !== version.current) return
      if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 40_000_000) throw new Error()
      onChange({ name: file.name, dataUrl, addedAt: new Date().toISOString(), width: image.naturalWidth, height: image.naturalHeight })
    } catch { if (request === version.current) setError('This photo could not be decoded. Choose another image.') }
    finally { if (request === version.current) setLoading(false) }
  }
  return <div><label>Pickup photo proof<input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" required onChange={event => { void select(event.target.files?.[0]) }} /></label>{loading && <p role="status">Preparing photo preview…</p>}{proof && <figure className="crm-proof-preview"><img src={proof.dataUrl} alt="Selected pickup laundry proof" /><figcaption>{proof.name} · Added {new Date(proof.addedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST<br />Photo retained for this CRM session; saved with the handover.</figcaption></figure>}{error && <p className="crm-error" role="alert">{error}</p>}</div>
}
