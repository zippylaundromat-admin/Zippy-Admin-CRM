import { createClient } from 'npm:@supabase/supabase-js@2.120.0'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const reply = (status: number, body: object) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, 'Content-Type': 'application/json' },
})

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors })
  if (request.method !== 'POST') return reply(405, { error: 'Method not allowed.' })
  const authorization = request.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) return reply(401, { error: 'Sign in to provision Admin staff.' })
  const url = Deno.env.get('SUPABASE_URL')!
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!anonKey || !serviceKey) return reply(503, { error: 'Admin staff provisioning is unavailable.' })
  const caller = createClient(url, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const server = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  let createdAuthId: string | null = null
  try {
    const { data: identity, error: identityError } = await caller.auth.getUser()
    if (identityError || !identity.user) return reply(401, { error: 'Sign in to provision Admin staff.' })
    const { data: session, error: sessionError } = await caller.rpc('admin_workspace_session')
    if (sessionError || session?.allowed !== true) return reply(403, { error: 'Active Admin access is required.' })
    if (Number(request.headers.get('Content-Length') || 0) > 16384) return reply(413, { error: 'Request too large.' })
    const source = await request.text()
    if (source.length > 16384) return reply(413, { error: 'Request too large.' })
    const input = JSON.parse(source)
    const name = typeof input.name === 'string' ? input.name.trim() : ''
    const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : ''
    const compactPhone = typeof input.phone === 'string' ? input.phone.trim().replace(/[\s()-]/g, '') : ''
    const phoneDigits = compactPhone.replace(/^(?:\+91|91)/, '')
    const phone = /^[6-9]\d{9}$/.test(phoneDigits) ? `+91${phoneDigits}` : ''
    const branchId = typeof input.branch_id === 'string' ? input.branch_id : ''
    const roleId = typeof input.role_id === 'string' ? input.role_id : ''
    const reason = typeof input.reason === 'string' ? input.reason.trim() : ''
    const password = typeof input.password === 'string' ? input.password : ''
    if (name.length < 2 || name.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      || !/^\+91[6-9]\d{9}$/.test(phone) || !branchId || !roleId || reason.length < 3 || reason.length > 1000
      || password.length < 12 || password.length > 72 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      return reply(400, { error: 'Check the name, email, mobile, branch, role, audit reason and password requirements.' })
    }
    const grants = Array.isArray(session.grants) ? session.grants : []
    const has = (module: string, action: string) => session.superAdmin === true || grants.some((grant: { branchId?: string; module?: string; action?: string }) => grant.branchId === branchId && grant.module === module && grant.action === action)
    if (!has('staff', 'manage') || !has('staff_accounts', 'manage_access') || !has('permissions', 'manage_access')) {
      return reply(403, { error: 'Your Admin role cannot provision staff for this branch.' })
    }
    if (session.superAdmin !== true && !session.branchIds?.includes(branchId)) return reply(403, { error: 'This branch is outside your Admin scope.' })

    const { data: created, error: createError } = await server.auth.admin.createUser({
      email, password, email_confirm: true,
      app_metadata: {
        zippy_admin_staff_provisioned_by: identity.user.id,
        zippy_admin_staff_branch_id: branchId,
        zippy_admin_staff_role_id: roleId,
      },
      user_metadata: { full_name: name },
    })
    if (createError || !created.user) return reply(400, { error: 'Unable to create the sign-in identity. The email may already be registered or the password may not meet policy.' })
    createdAuthId = created.user.id

    const { data: profileId, error: provisionError } = await caller.rpc('admin_provision_staff_identity', {
      p_auth_user_id: created.user.id, p_name: name, p_phone: phone,
      p_branch_id: branchId, p_role_id: roleId, p_reason: reason,
    })
    if (provisionError || typeof profileId !== 'string') {
      // Resolve an ambiguous network response before deleting the Auth identity.
      const { data: linked, error: lookupError } = await server.from('profiles').select('id').eq('auth_user_id', created.user.id).maybeSingle()
      if (lookupError) return reply(503, { error: 'Provisioning status could not be confirmed. Refresh staff before retrying this email.' })
      if (linked?.id) { createdAuthId = null; return reply(200, { ok: true, profile_id: linked.id }) }
      const { error: cleanupError } = await server.auth.admin.deleteUser(created.user.id)
      createdAuthId = null
      if (cleanupError) return reply(503, { error: 'Provisioning failed and identity cleanup needs administrator review. Do not retry with this email yet.' })
      return reply(403, { error: provisionError?.message || 'The selected role cannot be delegated for this branch.' })
    }
    createdAuthId = null
    return reply(200, { ok: true, profile_id: profileId })
  } catch {
    if (createdAuthId) {
      const { data: linked, error: lookupError } = await server.from('profiles').select('id').eq('auth_user_id', createdAuthId).maybeSingle()
      if (lookupError) return reply(503, { error: 'Provisioning status could not be confirmed. Refresh staff before retrying this email.' })
      if (linked?.id) return reply(200, { ok: true, profile_id: linked.id })
      const { error: cleanupError } = await server.auth.admin.deleteUser(createdAuthId)
      if (cleanupError) return reply(503, { error: 'Provisioning failed and identity cleanup needs administrator review. Do not retry with this email yet.' })
    }
    return reply(400, { error: 'Unable to provision Admin staff. Refresh staff and check the submitted details.' })
  }
})
