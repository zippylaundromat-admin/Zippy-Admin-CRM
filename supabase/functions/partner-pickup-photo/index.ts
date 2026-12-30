import { createClient } from 'npm:@supabase/supabase-js@2.120.0'

const options = { auth: { persistSession: false, autoRefreshToken: false } }
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const maxSize = 10 * 1024 * 1024
const respond = (status: number, body: object) => Response.json(body, {
  status, headers: { 'Cache-Control': 'no-store' },
})
async function digest(bytes: Uint8Array<ArrayBuffer>) {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}

Deno.serve(async request => {
  if (request.method !== 'POST') return respond(405, { error: 'Method not allowed' })
  const authorization = request.headers.get('Authorization') ?? ''
  if (!authorization.startsWith('Bearer ')) return respond(401, { error: 'Sign in first' })
  const route = request.headers.get('x-pickup-id') ?? ''
  const assignment = Number(request.headers.get('x-assignment-version'))
  const version = Number(request.headers.get('x-fulfillment-version'))
  const branchPhoto = request.headers.get('x-evidence-kind') === 'branch'
  const recover = request.headers.get('x-recover-evidence') === 'true'
  if (!uuid.test(route) || !Number.isSafeInteger(assignment) || assignment < 1 ||
      !Number.isSafeInteger(version) || version < 1) return respond(400, { error: 'Invalid assignment' })
  const url = Deno.env.get('SUPABASE_URL')!
  const rider = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    ...options, global: { headers: { Authorization: authorization } },
  })
  const { data: identity, error: authError } = await rider.auth.getUser(authorization.slice(7))
  if (authError || identity.user?.app_metadata.zippy_rider_pin !== true) {
    return respond(401, { error: 'Rider session required' })
  }
  try {
    const service = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, options)
    const bucket = service.storage.from('order-evidence')
    async function finish(attachment: string, hash: string, expectedVersion: number) {
      if (branchPhoto) {
        const { data, error } = await service.rpc('finish_partner_branch_photo', {
          p_id: route, p_assignment: assignment, p_attachment: attachment, p_hash: hash,
        })
        return error ? respond(409, { error: 'Unable to confirm branch evidence. Review the current pickup.' }) : respond(200, data)
      }
      const { error: proofError } = await service.rpc('verify_partner_pickup_photo', {
        p_attachment: attachment, p_hash: hash,
      })
      if (proofError) return respond(409, { error: 'Pickup changed. Review the current pickup.' })
      const { data, error } = await rider.rpc('confirm_partner_pickup', {
        p_id: route, p_assignment: assignment, p_version: expectedVersion, p_attachment: attachment,
      })
      return error ? respond(409, { error: 'Unable to confirm pickup. Review the current order.' }) : respond(200, data)
    }
    if (recover) {
      const { data: evidence, error } = await rider.rpc('partner_resume_pickup_photo', {
        p_id: route, p_assignment: assignment, p_branch_photo: branchPhoto,
      })
      if (error) return respond(409, { error: 'Pickup changed. Review the current pickup.' })
      if (!evidence) return respond(404, { error: 'No uploaded photo to recover' })
      if (evidence.submitted) return respond(200, { submitted: true })
      const { data: stored, error: storageError } = await bucket.download(evidence.path)
      if (storageError || !stored) return respond(503, { error: 'Unable to recover the uploaded photo' })
      if (stored.size !== evidence.size || await digest(new Uint8Array(await stored.arrayBuffer())) !== evidence.hash) {
        return respond(422, { error: 'Retake the pickup photo' })
      }
      return finish(evidence.id, evidence.hash, evidence.version)
    }
    const reader = request.body?.getReader()
    if (!reader) return respond(400, { error: 'Photo required' })
    const parts: Uint8Array[] = []
    let size = 0
    while (true) {
      const part = await reader.read()
      if (part.done) break
      size += part.value.byteLength
      if (size > maxSize) {
        await reader.cancel()
        return respond(413, { error: 'Photo is too large' })
      }
      parts.push(part.value)
    }
    const bytes = new Uint8Array(size)
    let offset = 0
    for (const part of parts) {
      bytes.set(part, offset)
      offset += part.byteLength
    }
    const matches = (start: number, signature: number[]) => signature.every((byte, index) => bytes[start + index] === byte)
    const mime = matches(0, [255,216,255]) && matches(size - 2, [255,217]) ? 'image/jpeg'
      : matches(0, [137,80,78,71,13,10,26,10]) ? 'image/png'
      : matches(0, [82,73,70,70]) && matches(8, [87,69,66,80]) ? 'image/webp'
      : null
    if (!mime) return respond(400, { error: 'Unsupported camera image' })
    const hash = await digest(bytes)
    const { data: evidence, error: scopeError } = await rider.rpc(branchPhoto ? 'partner_prepare_branch_photo' : 'partner_pickup_draft', {
      p_id: route, p_assignment: assignment, ...(branchPhoto ? {} : { p_action: 'prepare_photo' }),
      p_data: { mime, hash, size },
    })
    if (scopeError || !evidence) return respond(409, { error: 'Pickup changed. Refresh and try again.' })
    if (evidence.submitted) return respond(200, { submitted: true })
    const { error: uploadError } = await bucket.upload(evidence.path, bytes, { contentType: mime, upsert: false })
    if (uploadError) {
      const { data: stored } = await bucket.download(evidence.path)
      if (!stored || stored.size !== size || await digest(new Uint8Array(await stored.arrayBuffer())) !== hash) {
        return respond(503, { error: 'Unable to store the pickup photo' })
      }
    }
    return finish(evidence.id, hash, version)
  } catch {
    return respond(503, { error: 'Pickup photo service is unavailable' })
  }
})
