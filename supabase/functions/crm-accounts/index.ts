import { createClient } from 'npm:@supabase/supabase-js@2.120.0'

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const reply = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors })
  if (request.method !== 'POST') return reply(405, { error: 'Method not allowed.' })
  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) return reply(401, { error: 'Sign in to manage CRM accounts.' })
  const url = Deno.env.get('SUPABASE_URL')!
  const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: authorization } }, auth: { persistSession: false, autoRefreshToken: false } })
  const server = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
  let createdId: string | null = null
  try {
    const { data: identity, error: identityError } = await caller.auth.getUser()
    if (identityError || !identity.user) return reply(401, { error: 'Sign in to manage CRM accounts.' })
    const { data: session, error: sessionError } = await caller.rpc('admin_session')
    if (sessionError || !session?.allowed) return reply(403, { error: 'Administrator access required.' })
    if (Number(request.headers.get('Content-Length') || 0) > 16384) return reply(413, { error: 'Request too large.' })
    const source = await request.text()
    if (source.length > 16384) return reply(413, { error: 'Request too large.' })
    const { action, input, password = '' } = JSON.parse(source)
    if (!['save', 'reset'].includes(action) || !input || typeof input.name !== 'string' || typeof input.email !== 'string' || !Array.isArray(input.branchIds) || input.branchIds.length > 100) return reply(400, { error: 'Invalid account details.' })
    const creating = !input.id
    if ((creating || action === 'reset') && (typeof password !== 'string' || password.length < 12 || password.length > 72 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password))) return reply(400, { error: 'Use a password of 12–72 characters with a letter and number.' })
    // Validate the role and branch input before creating an Auth identity.
    const { data: directory, error: directoryError } = await caller.rpc('crm_account_directory')
    if (directoryError) throw directoryError
    if (!directory.roles.some((role: { id: string }) => role.id === input.roleId) || !input.branchIds.length) return reply(400, { error: 'Choose a CRM role and branches.' })
    const { data: branches, error: branchesError } = await caller.rpc('branch_directory')
    if (branchesError) throw branchesError
    if (input.branchIds.some((id: string) => !branches.some((branch: { id: string; is_active: boolean }) => branch.id === id && (branch.is_active || input.status === 'Inactive')))) return reply(400, { error: 'Choose valid active branches.' })
    let authId: string
    if (creating) {
      if (action !== 'save' || input.status !== 'Active') return reply(400, { error: 'New CRM accounts must be active.' })
      const { data, error } = await server.auth.admin.createUser({ email: input.email.trim().toLowerCase(), password, email_confirm: true,
        app_metadata: { crm_provisioned_by: session.profile_id }, user_metadata: { full_name: input.name.trim() } })
      if (error || !data.user) return reply(400, { error: 'Unable to create identity. The email may already be registered or the password may not meet policy.' })
      authId = data.user.id; createdId = authId
    } else {
      if (!directory.accounts.some((account: { id: string }) => account.id === input.id)) return reply(404, { error: 'CRM account unavailable.' })
      const { data, error } = await server.from('profiles').select('auth_user_id,email,status').eq('id', input.id).single()
      if (error || !data?.auth_user_id || data.email.toLowerCase() !== input.email.trim().toLowerCase()) return reply(400, { error: 'Account unavailable. Sign-in email cannot be changed here.' })
      authId = data.auth_user_id
      if (action === 'reset') {
        if (data.status !== 'active') return reply(400, { error: 'Reactivate this account before resetting its password.' })
        // Recheck authorization immediately before the privileged credential change.
        const { data: access, error: accessError } = await caller.rpc('admin_session')
        if (accessError || !access?.allowed) return reply(403, { error: 'Administrator access required.' })
        const { error: resetError } = await server.auth.admin.updateUserById(authId, { password })
        if (resetError) return reply(400, { error: 'Unable to update password. Check the password policy and retry.' })
        return reply(200, { ok: true })
      }
    }
    const { error: saveError } = await caller.rpc('save_crm_account', { p_input: input, p_auth_user_id: authId })
    if (saveError) throw saveError
    createdId = null
    return reply(200, { ok: true })
  } catch {
    if (createdId) {
      // A new identity without committed assignments cannot enter either workspace.
      const { error } = await server.auth.admin.deleteUser(createdId)
      if (error) return reply(500, { error: 'Provisioning did not complete. Contact your administrator before retrying this email.' })
    }
    return reply(400, { error: 'Unable to save CRM account. Refresh the account list and check the details before retrying.' })
  }
})
