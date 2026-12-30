import { createClient } from 'npm:@supabase/supabase-js@2.120.0'

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
}
const reply = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers })
const denied = () => reply(401, { error: 'Invalid mobile number or PIN.' })
const authOptions = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
const encoder = new TextEncoder()

async function hmacHex(secret: string, message: string) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const bytes = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(message)))
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

function constantTimeEqual(left: string, right: string) {
  let mismatch = left.length ^ right.length
  const length = Math.max(left.length, right.length)
  for (let index = 0; index < length; index++) {
    mismatch |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0)
  }
  return mismatch === 0
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return reply(405, { error: 'Method not allowed.' })
  try {
    const url = Deno.env.get('SUPABASE_URL')
    const anon = Deno.env.get('SUPABASE_ANON_KEY')
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    const testPhone = (Deno.env.get('CUSTOMER_INTERNAL_TEST_PHONE') ?? '').replace(/\D/g, '')
    const testPin = Deno.env.get('CUSTOMER_INTERNAL_TEST_PIN') ?? ''
    const testEmail = Deno.env.get('CUSTOMER_INTERNAL_TEST_EMAIL') ?? ''
    const testPassword = Deno.env.get('CUSTOMER_INTERNAL_TEST_PASSWORD') ?? ''
    const pepper = Deno.env.get('CUSTOMER_INTERNAL_LOGIN_PEPPER') ?? ''
    if (!url || !anon || !serviceKey || !/^[6-9]\d{9}$/.test(testPhone) ||
      !/^\d{4}$/.test(testPin) || !testEmail || !testPassword || pepper.length < 32) {
      return reply(503, { error: 'Internal test sign-in is unavailable.' })
    }
    const contentLength = Number(request.headers.get('content-length') ?? '0')
    if (contentLength > 2048) return reply(413, { error: 'Request too large.' })
    const source = await request.text()
    if (source.length > 2048) return reply(413, { error: 'Request too large.' })
    let input: unknown
    try { input = JSON.parse(source) } catch { return reply(400, { error: 'Invalid request.' }) }
    if (!input || typeof input !== 'object') return reply(400, { error: 'Invalid request.' })
    const body = input as Record<string, unknown>
    const mobile = typeof body.mobile === 'string' ? body.mobile.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '') : ''
    const pin = typeof body.pin === 'string' ? body.pin : ''
    if (!/^[6-9]\d{9}$/.test(mobile) || !/^\d{4}$/.test(pin)) return denied()

    const service = createClient(url, serviceKey, { auth: authOptions })
    const bucket = await hmacHex(pepper, `customer-internal-rate:${testPhone}`)
    const { data: allowed, error: limitError } = await service.rpc('customer_internal_pin_rate_limit', {
      p_phone_bucket: bucket,
    })
    if (limitError) return reply(503, { error: 'Internal test sign-in is unavailable.' })
    if (allowed !== true) return reply(429, { error: 'Too many attempts. Try again in 15 minutes.' })

    const suppliedProof = await hmacHex(pepper, `customer-internal-pin:${pin}`)
    const expectedProof = await hmacHex(pepper, `customer-internal-pin:${testPin}`)
    if (mobile !== testPhone || !constantTimeEqual(suppliedProof, expectedProof)) return denied()

    const phoneE164 = `+91${testPhone}`
    const { data: profile, error: profileError } = await service
      .from('profiles')
      .select('auth_user_id,phone_e164,status,identity_status,merged_into_profile_id')
      .eq('phone_e164', phoneE164)
      .eq('status', 'active')
      .eq('identity_status', 'verified')
      .is('merged_into_profile_id', null)
      .maybeSingle()
    if (profileError || !profile?.auth_user_id) return denied()

    const client = createClient(url, anon, { auth: authOptions })
    const { data, error } = await client.auth.signInWithPassword({ email: testEmail, password: testPassword })
    if (error || !data.session || data.user?.id !== profile.auth_user_id) {
      await client.auth.signOut({ scope: 'local' })
      return denied()
    }
    return reply(200, { session: { refresh_token: data.session.refresh_token } })
  } catch {
    return reply(503, { error: 'Internal test sign-in is unavailable.' })
  }
})
