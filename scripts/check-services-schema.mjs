import { loadEnv } from 'vite'

const env = { ...loadEnv(process.argv[2] || 'production', process.cwd(), 'VITE_'), ...process.env }
const url = env.VITE_SUPABASE_URL?.trim()
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim()
if (url !== 'https://nriywprdmcgqxkukrkla.supabase.co' || !/^sb_publishable_[A-Za-z0-9_-]+$/.test(key || '')) {
  throw new Error('Configure the existing project URL and public publishable key before deploying Services & Pricing.')
}
async function read(path) {
  const response = await fetch(`${url}/rest/v1/${path}`, { headers: { apikey: key }, signal: AbortSignal.timeout(15000) })
  if (!response.ok) throw new Error(`Services migration gate failed: HTTP ${response.status}. Deployment stopped.`)
  return response.json()
}
const permissions = await read('rpc/service_permissions')
if (permissions.schema_version !== '20261207120000') throw new Error('The validated Services migration is not installed. Deployment stopped.')
await read('services?select=id,code,name,category,description,billing_unit,unit_price_paise,minimum_quantity,turnaround_minutes,is_active,image_path,updated_at&limit=0')
console.log('PASS: validated Services schema version and API columns are available. No data was changed.')
