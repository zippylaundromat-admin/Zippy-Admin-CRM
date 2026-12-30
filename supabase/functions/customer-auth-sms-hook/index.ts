import { Webhook } from 'npm:standardwebhooks@1.0.0'
import { createClient } from 'npm:@supabase/supabase-js@2'

const MAX_BODY_BYTES = 16 * 1024
const WABRIDGE_URL = 'https://web.wabridge.com/bsp/api/send_sms'
const APPROVED_OTP_TEMPLATE_ID = '200320'
const APPROVED_OTP_TEMPLATE = 'Dear Customer, your OTP to log in to Zippy Laundromat is {#num#}. Please do not share this OTP with anyone.\n\n-Team Zippy Laundromat'

function reply(status: number, message?: string) {
  return new Response(JSON.stringify(message ? { error: message } : {}), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })
}

Deno.serve(async request => {
  if (request.method !== 'POST') return reply(405, 'Method not allowed.')

  const hookSecret = Deno.env.get('SEND_SMS_HOOK_SECRET')
  if (!hookSecret?.startsWith('v1,whsec_')) {
    console.error('customer-auth-sms-hook: signing_secret_missing')
    return reply(503, 'Customer OTP delivery is not configured.')
  }

  const declaredLength = Number(request.headers.get('content-length') || 0)
  if (declaredLength > MAX_BODY_BYTES) return reply(413, 'Request too large.')

  let phone: string
  let otp: string
  try {
    const payloadText = await request.text()
    if (new TextEncoder().encode(payloadText).byteLength > MAX_BODY_BYTES) {
      return reply(413, 'Request too large.')
    }

    const signingSecret = hookSecret.replace(/^v1,whsec_/, '')
    const webhook = new Webhook(signingSecret)
    const event = webhook.verify(payloadText, Object.fromEntries(request.headers)) as {
      user?: { phone?: unknown }
      sms?: { otp?: unknown }
    }
    const signedPhone = typeof event.user?.phone === 'string' ? event.user.phone : ''
    phone = signedPhone.startsWith('+') ? signedPhone : `+${signedPhone}`
    otp = typeof event.sms?.otp === 'string' ? event.sms.otp : ''
    const phoneValid = /^\+[1-9]\d{7,14}$/.test(phone)
    const otpValid = /^\d{4,8}$/.test(otp)
    if (!phoneValid || !otpValid) {
      console.error('customer-auth-sms-hook: invalid_signed_payload', { phoneValid, otpValid })
      return reply(400, 'Invalid authentication message.')
    }
  } catch {
    console.error('customer-auth-sms-hook: signature_verification_failed')
    return reply(401, 'Invalid authentication hook request.')
  }

  const number = phone.slice(1)
  if (!/^[1-9]\d{7,14}$/.test(number)) return reply(400, 'Invalid recipient number.')

  // The signed Auth hook is the final pre-dispatch gate, including callers
  // that skip the Customer App's eligibility check.
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceKey) {
    console.error('customer-auth-sms-hook: eligibility_configuration_missing')
    return reply(503, 'Customer OTP delivery is not configured.')
  }
  try {
    const db = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const { data: profiles, error: profilesError } = await db
      .from('profiles').select('id').eq('phone_e164', phone)
    if (profilesError) throw profilesError
    if (profiles && profiles.length > 0) {
      const { data: riderRole, error: roleError } = await db
        .from('roles').select('id').eq('code', 'rider').single()
      if (roleError || !riderRole) throw roleError ?? Error('Rider role unavailable')
      const { data: assignments, error: assignmentError } = await db
        .from('role_assignments').select('profile_id')
        .eq('role_id', riderRole.id).in('profile_id', profiles.map(profile => profile.id))
        .limit(1)
      if (assignmentError) throw assignmentError
      if (assignments && assignments.length > 0) {
        console.warn('customer-auth-sms-hook: rider_number_denied')
        return reply(403, 'This mobile number is registered as a Rider and cannot log in to the Customer App')
      }
    }
  } catch {
    console.error('customer-auth-sms-hook: eligibility_lookup_failed')
    return reply(503, 'Customer OTP delivery is temporarily unavailable.')
  }

  const appKey = Deno.env.get('WABRIDGE_APP_KEY')
  const authKey = Deno.env.get('WABRIDGE_AUTH_KEY')
  if (!appKey || !authKey) {
    console.error('customer-auth-sms-hook: provider_credentials_missing')
    return reply(503, 'Customer OTP delivery is not configured.')
  }

  try {
    const response = await fetch(WABRIDGE_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_id: appKey,
        api_password: authKey,
        sender: 'ZIPPYD',
        template_id: APPROVED_OTP_TEMPLATE_ID,
        sms_type: 'OTP',
        sms_encoding: 1,
        number,
        message: APPROVED_OTP_TEMPLATE.replace('{#num#}', otp),
      }),
      signal: AbortSignal.timeout(10_000),
    })

    const result = await response.json().catch(() => null) as { code?: unknown } | null
    const providerCode = result?.code === 200 || result?.code === '200' ? '200'
      : typeof result?.code === 'number' && Number.isInteger(result.code) ? String(result.code)
      : typeof result?.code === 'string' && /^\d{3,4}$/.test(result.code) ? result.code
      : 'unrecognized'
    if (!response.ok || providerCode !== '200') {
      console.error('customer-auth-sms-hook: provider_rejected', { httpStatus: response.status, providerCode })
      // Do not log the phone number, OTP, keys, or provider response body.
      return reply(502, 'Unable to deliver the verification code.')
    }
    return reply(200)
  } catch {
    console.error('customer-auth-sms-hook: provider_request_failed')
    // This endpoint receives OTPs. Keep exception details and request content out of logs.
    return reply(502, 'Unable to deliver the verification code.')
  }
})
