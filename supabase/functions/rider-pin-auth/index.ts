import { createClient } from 'npm:@supabase/supabase-js@2.120.0'

const authOptions = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
}
const reply = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers })
const invalidLogin = () => reply(401, { error: 'Invalid mobile number or PIN.' })
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const encoder = new TextEncoder()

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return reply(405, { error: 'Method not allowed.' })
  try {
    const url = Deno.env.get('SUPABASE_URL')
    const anon = Deno.env.get('SUPABASE_ANON_KEY')
    const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    const pepper = Deno.env.get('RIDER_PIN_PEPPER')
    if (!url || !anon || !service || !pepper || !/^[0-9a-f]{64}$/.test(pepper)) {
      return reply(503, { error: 'Rider authentication is unavailable.' })
    }
    if (Number(request.headers.get('content-length')) > 4096) return reply(413, { error: 'Request too large.' })
    const source = await request.text()
    if (source.length > 4096) return reply(413, { error: 'Request too large.' })
    let input
    try { input = JSON.parse(source) } catch { return reply(400, { error: 'Invalid request.' }) }
    if (!input || typeof input !== 'object' || !['login', 'save'].includes(input.action)) {
      return reply(400, { error: 'Invalid request.' })
    }
    const phone = typeof input.mobile === 'string'
      ? '+91' + input.mobile.trim().replace(/[\s()-]/g, '').replace(/^\+91/, '') : ''
    const pin = input.pin ?? ''
    if (!/^\+91[6-9][0-9]{9}$/.test(phone) || typeof pin !== 'string' || (pin && !/^[0-9]{4}$/.test(pin))) {
      return input.action === 'login' ? invalidLogin() : reply(400, { error: 'Enter a valid mobile number and four-digit PIN.' })
    }
    const key = await crypto.subtle.importKey('raw', encoder.encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    async function digest(message: string) {
      const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(message)))
      return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
    }
    const proof = pin ? await digest('rider-pin:' + pin) : null
    const passwordFor = async (email: string) => 'Zp!9_' + await digest('rider-auth-password:' + email)
    const server = createClient(url, service, { auth: authOptions })

    if (input.action === 'login') {
      if (!proof) return invalidLogin()
      const ip = request.headers.get('x-real-ip') || request.headers.get('cf-connecting-ip') || 'unknown'
      const { data: result, error } = await server.rpc('verify_rider_pin', {
        p_phone: phone, p_proof: proof, p_phone_bucket: await digest('rate-mobile:' + phone),
        p_ip_bucket: await digest('rate-network:' + ip),
      })
      if (error) return reply(503, { error: 'Rider authentication is unavailable.' })
      if (result?.limited) return reply(429, { error: 'Too many attempts. Try again in 15 minutes.' })
      if (!result?.auth_id || !result.email || !result.version) return invalidLogin()
      const client = createClient(url, anon, { auth: authOptions })
      const { data, error: signInError } = await client.auth.signInWithPassword({
        email: result.email, password: await passwordFor(result.email),
      })
      if (signInError || !data.session || data.user?.id !== result.auth_id) return invalidLogin()
      const { data: current } = await server.rpc('rider_pin_session_current', {
        p_auth_id: result.auth_id, p_version: result.version,
      })
      if (current !== true) {
        await client.auth.signOut({ scope: 'local' })
        return invalidLogin()
      }
      return reply(200, { session: data.session })
    }

    const authorization = request.headers.get('authorization')
    if (!authorization?.startsWith('Bearer ')) return reply(401, { error: 'Sign in to manage riders.' })
    const caller = createClient(url, anon, { auth: authOptions, global: { headers: { Authorization: authorization } } })
    const { data: identity, error: identityError } = await caller.auth.getUser()
    if (identityError || !identity.user) return reply(401, { error: 'Sign in to manage riders.' })
    const { data: access, error: accessError } = await caller.rpc('admin_session')
    if (accessError || !access?.allowed) return reply(403, { error: 'Administrator access required.' })
    const name = typeof input.name === 'string' ? input.name.trim() : ''
    if (name.length < 2 || name.length > 160 || !uuid.test(input.branch_id)
      || (input.id != null && (!uuid.test(input.id) || !Number.isFinite(Date.parse(input.updated_at))))
      || (!input.id && !proof)) return reply(400, { error: 'Enter rider details, an active branch and a four-digit PIN for new riders.' })
    const payload = {
      actor: identity.user.id, id: input.id ?? null, updated_at: input.updated_at ?? null,
      name, branch_id: input.branch_id, phone, proof,
    }
    const errorReply = (error: { code?: string; message: string }) => {
      if (error.code === '23505') return reply(409, { error: 'This mobile number is already in use.' })
      if (error.code === '40001') return reply(409, { error: 'The rider changed. Refresh and try again.' })
      if (error.code === '42501') return reply(403, { error: 'This rider or branch is unavailable to your account.' })
      if (error.code === '22023') return reply(400, { error: error.message })
      return reply(503, { error: 'Unable to save the rider account.' })
    }
    const saved = await server.rpc('admin_rider_pin_save', { p_request: payload })
    if (saved.error) return errorReply(saved.error)
    if (saved.data?.ok) return reply(200, { ok: true })
    if (!saved.data?.needs_identity) return reply(503, { error: 'Unable to save the rider account.' })
    const email = `rider-${crypto.randomUUID()}@rider-auth.invalid`
    const { data: created, error: createError } = await server.auth.admin.createUser({
      email, password: await passwordFor(email), email_confirm: true,
      app_metadata: { zippy_rider_pin: true, provisioned_by: identity.user.id },
      user_metadata: { full_name: name },
    })
    if (createError || !created.user) return reply(503, { error: 'Unable to provision the rider identity.' })
    const persisted = await server.rpc('admin_rider_pin_save', { p_request: { ...payload, auth_user_id: created.user.id } })
    if (persisted.error) {
      // Only compensate a confirmed rollback. A timed-out request may already have committed.
      if (['22023', '23505', '40001', '42501'].includes(persisted.error.code)) {
        await server.auth.admin.deleteUser(created.user.id)
      }
      return errorReply(persisted.error)
    }
    return persisted.data?.ok ? reply(200, { ok: true }) : reply(503, { error: 'Unable to save the rider account.' })
  } catch {
    return reply(503, { error: 'Rider authentication is unavailable.' })
  }
})
