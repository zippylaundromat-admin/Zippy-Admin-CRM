import { createClient } from 'npm:@supabase/supabase-js@2.120.0'

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
const authOptions = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (request.method !== 'POST') return json(405, { error: 'Method not allowed.' })
  const bearer = request.headers.get('authorization')
  if (!bearer?.startsWith('Bearer ')) return json(401, { error: 'Sign in to manage Admin credentials.' })
  const url = Deno.env.get('SUPABASE_URL'), anon = Deno.env.get('SUPABASE_ANON_KEY'), service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !anon || !service) return json(503, { error: 'Credential service unavailable.' })
  try {
    if (Number(request.headers.get('content-length') || 0) > 4096) return json(413, { error: 'Request too large.' })
    const source = await request.text()
    if (source.length > 4096) return json(413, { error: 'Request too large.' })
    const input = JSON.parse(source)
    const currentPassword = typeof input.current_password === 'string' ? input.current_password : ''
    const newPassword = typeof input.new_password === 'string' ? input.new_password : ''
    const confirmPassword = typeof input.confirm_password === 'string' ? input.confirm_password : ''
    const newEmail = typeof input.new_email === 'string' ? input.new_email.trim().toLowerCase() : ''
    if (!currentPassword || (!newPassword && !newEmail) || (newPassword && (newPassword !== confirmPassword || newPassword.length < 12 || newPassword.length > 72 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword))) || (newEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail))) return json(400, { error: 'Check your current password, email and matching new password.' })
    const caller = createClient(url, anon, { auth: authOptions, global: { headers: { Authorization: bearer } } })
    const identity = await caller.auth.getUser()
    if (identity.error || !identity.data.user?.email) return json(401, { error: 'Sign in to manage Admin credentials.' })
    const access = await caller.rpc('admin_workspace_session')
    if (access.error || access.data?.allowed !== true) return json(403, { error: 'Active Admin access is required.' })
    const verifier = createClient(url, anon, { auth: authOptions })
    const checked = await verifier.auth.signInWithPassword({ email: identity.data.user.email, password: currentPassword })
    if (checked.error || checked.data.user?.id !== identity.data.user.id) return json(401, { error: 'Current password is incorrect.' })
    await verifier.auth.signOut({ scope: 'local' })
    if (newPassword && newPassword === currentPassword) return json(400, { error: 'Choose a different new password.' })
    const server = createClient(url, service, { auth: authOptions })
    const updates: { email?: string; email_confirm?: boolean; password?: string } = {}
    if (newEmail && newEmail !== identity.data.user.email.toLowerCase()) { updates.email = newEmail; updates.email_confirm = true }
    if (newPassword) updates.password = newPassword
    if (!Object.keys(updates).length) return json(400, { error: 'Enter a new email or password.' })
    const changed = await server.auth.admin.updateUserById(identity.data.user.id, updates)
    if (changed.error) return json(400, { error: 'Credential update failed. The email may be in use or the password may not meet policy.' })
    let profileSynced = true
    if (updates.email) {
      const profile = await server.from('profiles').update({ email: updates.email }).eq('auth_user_id', identity.data.user.id).select('id').single()
      profileSynced = !profile.error && !!profile.data
    }
    const revoked = await server.auth.admin.signOut(bearer.slice(7), 'global')
    if (revoked.error) return json(503, { error: 'Credentials changed, but session revocation needs administrator review. Sign out now.', changed: true })
    if (!profileSynced) return json(503, { error: 'Credentials changed, but profile email sync needs administrator review.', changed: true })
    return json(200, { ok: true, sign_in_again: true })
  } catch {
    return json(400, { error: 'Invalid credential request.' })
  }
})
