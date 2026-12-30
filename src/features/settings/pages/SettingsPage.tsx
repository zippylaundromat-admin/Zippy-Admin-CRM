import { useEffect, useState, type FormEvent } from 'react'
import { getSupabaseClient } from '@/lib/supabase/client'
import { AdminCredentialsPanel } from '../components/AdminCredentialsPanel'
import { useManagement } from '@/features/management/context/ManagementContext'
import type { WorkspaceSettings } from '@/features/management/types'
import { AdminSkeleton, PageHeading, Panel, Field, Badge } from '@/components/admin/Primitives'
import { Button } from '@/components/ui/Button'
export function SettingsPage() {
  const management = useManagement(), [draft, setDraft] = useState<WorkspaceSettings>({ ...management.state.settings }), [error, setError] = useState('')
  const [saved, setSaved] = useState<WorkspaceSettings | null>(null), [profileId, setProfileId] = useState<string | null>(null), [organizationId, setOrganizationId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true), [saving, setSaving] = useState(false), [message, setMessage] = useState('')
  const [existingPreferences, setExistingPreferences] = useState<Record<string, unknown>>({})
  useEffect(() => {
    let active = true
    async function load() {
      const client = getSupabaseClient(), auth = await client.auth.getUser()
      if (!auth.data.user) { if (active) { setError('Sign in to view settings.'); setLoading(false) } return }
      const [profile, organization] = await Promise.all([
        client.from('profiles').select('id').eq('auth_user_id', auth.data.user.id).single(),
        client.from('organization_settings').select('id,business_name,operations_email,phone_e164,address,invoice_footer_note').eq('singleton', true).single(),
      ])
      if (!active) return
      if (profile.error || !profile.data || organization.error || !organization.data) { setError('Unable to load authorized settings.'); setLoading(false); return }
      const preferences = await client.from('user_preferences').select('workspace_preferences').eq('profile_id', profile.data.id).maybeSingle()
      if (!active) return
      if (preferences.error) { setError('Unable to load workspace preferences.'); setLoading(false); return }
      const personal = (preferences.data?.workspace_preferences ?? {}) as Partial<WorkspaceSettings>
      setExistingPreferences(personal)
      const next: WorkspaceSettings = { businessName: organization.data.business_name, email: organization.data.operations_email,
        phone: organization.data.phone_e164.replace(/^\+91/, ''), address: organization.data.address,
        documentNote: organization.data.invoice_footer_note ?? '', density: personal.density === 'Compact' ? 'Compact' : 'Comfortable',
        lowStockAlerts: personal.lowStockAlerts !== false, dailySummary: personal.dailySummary === true, emailAlerts: personal.emailAlerts === true }
      setDraft(next); setSaved(next); setProfileId(profile.data.id); setOrganizationId(organization.data.id); setLoading(false)
    }
    void load(); return () => { active = false }
  }, [])
  function set<K extends keyof WorkspaceSettings>(key: K, value: WorkspaceSettings[K]) { setDraft((previous) => ({ ...previous, [key]: value })); setError('') }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!organizationId || !profileId || saving) return
    const businessName = draft.businessName.trim(), email = draft.email.trim(), address = draft.address.trim(), documentNote = draft.documentNote.trim()
    if (businessName.length < 2 || businessName.length > 80 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^[6-9]\d{9}$/.test(draft.phone) || address.length < 8 || address.length > 300 || documentNote.length > 300) { setError('Enter valid organization details.'); return }
    setSaving(true); setError(''); setMessage('')
    const client = getSupabaseClient()
    const changed = !saved || businessName !== saved.businessName || email !== saved.email || draft.phone !== saved.phone || address !== saved.address || documentNote !== saved.documentNote
    if (changed) {
      const result = await client.from('organization_settings').update({ business_name: businessName, operations_email: email, phone_e164: `+91${draft.phone}`, address, invoice_footer_note: documentNote || null, updated_by: profileId }).eq('id', organizationId).select('id').single()
      if (result.error || !result.data) { setError('Unable to save organization settings. Check your Admin permission.'); setSaving(false); return }
    }
    const workspace_preferences = { ...existingPreferences, density: draft.density, lowStockAlerts: draft.lowStockAlerts, dailySummary: draft.dailySummary, emailAlerts: draft.emailAlerts }
    const preferences = await client.from('user_preferences').upsert({ profile_id: profileId, workspace_preferences }, { onConflict: 'profile_id' })
    if (preferences.error) { setError('Organization saved, but workspace preferences could not be saved.'); setSaving(false); return }
    const next = { ...draft, businessName, email, address, documentNote }
    management.settings(next); setExistingPreferences(workspace_preferences); setSaved(next); setDraft(next); setMessage('Settings saved.'); setSaving(false)
  }
  if (loading) return <><PageHeading eyebrow="A WORKSPACE THAT FEELS LIKE YOURS" title="Settings" description="Global preferences, organization details and document messaging." actions={<Badge>Global settings</Badge>} /><Panel title="Organization profile"><AdminSkeleton variant="detail" rows={5} /></Panel><Panel title="Workspace preferences"><AdminSkeleton variant="detail" rows={4} /></Panel></>
  return <><PageHeading eyebrow="A WORKSPACE THAT FEELS LIKE YOURS" title="Settings" description="Global preferences, organization details and document messaging." actions={<Badge>Global settings</Badge>} /><form onSubmit={submit}><Panel title="Organization profile"><div className="m3-form-body admin-form-grid"><Field label="Business display name"><input required minLength={2} maxLength={80} value={draft.businessName} onChange={(event) => set('businessName', event.target.value)} /></Field><Field label="Operations email"><input type="email" required maxLength={100} value={draft.email} onChange={(event) => set('email', event.target.value)} /></Field><Field label="Contact mobile"><input type="tel" required pattern="[6-9][0-9]{9}" maxLength={10} value={draft.phone} onChange={(event) => set('phone', event.target.value)} /></Field><Field label="Currency / timezone"><input readOnly value="INR · Asia/Kolkata" /></Field><div className="admin-full-field"><Field label="Business address"><textarea required minLength={8} maxLength={300} value={draft.address} onChange={(event) => set('address', event.target.value)} /></Field></div></div></Panel><Panel title="Workspace preferences"><div className="m3-form-body"><Field label="Table density"><select value={draft.density} onChange={(event) => set('density', event.target.value as WorkspaceSettings['density'])}><option>Comfortable</option><option>Compact</option></select></Field>{(['lowStockAlerts', 'dailySummary', 'emailAlerts'] as const).map((key) => <label className="m3-preference" key={key}><span><strong>{key === 'lowStockAlerts' ? 'Show low-stock alerts' : key === 'dailySummary' ? 'Daily summary preference' : 'Email alert preference'}</strong><small>{key === 'lowStockAlerts' ? 'Controls the inventory reorder banner.' : 'Saved as a preference only; no notification service or email is connected.'}</small></span><input type="checkbox" checked={draft[key]} onChange={(event) => set(key, event.target.checked)} /></label>)}<Field label="Document footer note"><textarea maxLength={300} value={draft.documentNote} onChange={(event) => set('documentNote', event.target.value)} /></Field><p className="admin-callout">The footer note appears on invoice print views. Tax rules, legal invoice configuration, real notification delivery and authentication are outside this static preview. Preferences are saved to your account.</p>{error && <p className="admin-form-error" role="alert">{error}</p>}{message && <p role="status">{message}</p>}<div className="admin-form-actions"><Button variant="secondary" onClick={() => { if (saved) setDraft({ ...saved }); setError(''); setMessage('') }}>Discard edits</Button><Button type="submit" disabled={loading || saving}>{saving ? 'Saving…' : 'Save settings'}</Button></div></div></Panel></form><AdminCredentialsPanel /></>
}
