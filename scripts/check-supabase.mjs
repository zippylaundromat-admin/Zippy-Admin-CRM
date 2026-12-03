import { createServer } from 'vite'

// Use Vite's env loading and module pipeline, just like this app.
const server = await createServer({
  mode: process.argv[2] || 'development',
  server: { middlewareMode: true, watch: null, hmr: false, ws: false },
  appType: 'custom',
})

try {
  const { getSupabaseClient } = await server.ssrLoadModule('/src/lib/supabase/client.ts')
  const client = getSupabaseClient()
  if (getSupabaseClient() !== client) throw new Error('Supabase client was not reused.')

  const { readSupabaseConfig } = await server.ssrLoadModule('/src/lib/supabase/config.ts')
  const { url, key } = readSupabaseConfig(server.config.env)
  // No table rows, sign-ins, writes, or migrations. The Data API's OpenAPI
  // document requires a secret key on this project; OPTIONS preserves that boundary.
  for (const [method, endpoint] of [['GET', '/auth/v1/settings'], ['OPTIONS', '/rest/v1/']]) {
    const response = await fetch(`${url}${endpoint}`, {
      method,
      headers: { apikey: key },
      signal: AbortSignal.timeout(15_000),
    })
    if (!response.ok) throw new Error(`${endpoint} returned HTTP ${response.status}.`)
    if (method === 'GET') await response.json()
    else await response.body?.cancel()
    console.log(`PASS ${method} ${endpoint}: HTTP ${response.status}`)
  }
  console.log('Supabase client initialized; Auth and Data API connectivity verified for nriywprdmcgqxkukrkla. No database changes made.')
} catch (error) {
  // Never print request headers, environment values, or response bodies.
  console.error(`Supabase connectivity check failed: ${error instanceof Error ? error.message : 'Unknown error'}`)
  process.exitCode = 1
} finally {
  await server.close()
}
