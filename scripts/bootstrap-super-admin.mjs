import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, lstatSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createClient } from '@supabase/supabase-js'

const project = 'nriywprdmcgqxkukrkla'
const email = 'admin@gmail.com'
const version = '20261207130000'
if (!process.argv.includes('--apply')) throw new Error('Operator-only command. Pass --apply to create the Auth user and global Super Admin access.')

function cli(args) {
  const result = spawnSync('supabase', [...args, '--output-format', 'json'], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 })
  if (result.status !== 0) throw new Error(`Authenticated CLI operation failed (${args[0]} ${args[1]}). No credentials were logged.`)
  return JSON.parse(result.stdout)
}

async function bootstrap() {
  // CLI secret remains in process memory only, never a frontend env var or file.
  const response = cli(['projects', 'api-keys', `--remote=${project}`, '--reveal'])
  const keys = Array.isArray(response) ? response : response.keys
  const key = keys?.find(item => item.name === 'service_role')?.api_key
  if (!key) throw new Error('Auth Admin key is unavailable through the authenticated CLI.')
  const client = createClient(`https://${project}.supabase.co`, key, { auth: {
    persistSession: false, autoRefreshToken: false, detectSessionInUrl: false,
  } })
  let existing
  for (let page = 1; ; page += 1) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw new Error('Unable to inspect existing Auth identities.')
    existing = data.users.find(user => user.email?.toLowerCase() === email)
    if (existing || data.users.length < 1000) break
  }
  if (!existing) {
    const path = '.env.development.local'
    if (existsSync(path) && lstatSync(path).isSymbolicLink()) throw new Error('Development credential file must not be a symlink.')
    const source = existsSync(path) ? readFileSync(path, 'utf8') : ''
    const configuredEmail = source.match(/^DEV_ADMIN_EMAIL=(.*)$/m)?.[1]?.trim()
    const configuredPassword = source.match(/^DEV_ADMIN_PASSWORD=(.*)$/m)?.[1]?.trim()
    if (configuredEmail && configuredEmail !== email) throw new Error('Development Admin email does not match the bootstrap identity.')
    if (configuredPassword && configuredPassword.length < 24) throw new Error('Use a unique development bootstrap password of at least 24 characters.')
    const password = configuredPassword || `${randomBytes(32).toString('base64url')}aA7!`
    const additions = `${configuredEmail ? '' : `DEV_ADMIN_EMAIL=${email}\n`}${configuredPassword ? '' : `DEV_ADMIN_PASSWORD=${password}\n`}`
    if (additions) writeFileSync(path, `${source}${source && !source.endsWith('\n') ? '\n' : ''}${additions}`, { mode: 0o600 })
    chmodSync(path, 0o600)
    const { data, error } = await client.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { full_name: 'Super Admin' },
    })
    if (error || !data.user) throw new Error('Auth Admin creation did not complete. The local credential file was retained for secure recovery; existing users were not reset.')
    console.log('Created confirmed Admin Auth identity. Initial credentials are stored only in the owner-readable .env.development.local file.')
  } else {
    console.log('Reusing existing Admin Auth identity; password was not changed and no autofill password was generated.')
  }
  const history = cli(['db', 'query', `--remote=${project}`, '--read-only',
    `SELECT version FROM supabase_migrations.schema_migrations WHERE version='${version}'`])
  if (history.rows?.length) {
    console.log('Super Admin bootstrap migration is already recorded. No role or session was changed.')
    return
  }
  const migration = readFileSync(`supabase/migrations/${version}_bootstrap_super_admin.sql`, 'utf8')
  const delimiter = '$bootstrap_migration_source$'
  if (migration.includes(delimiter)) throw new Error('Unexpected SQL delimiter.')
  const sql = `BEGIN;\n${migration}\nSET CONSTRAINTS ALL IMMEDIATE;\nINSERT INTO supabase_migrations.schema_migrations(version,name,statements) VALUES('${version}','bootstrap_super_admin',ARRAY[${delimiter}${migration}${delimiter}]);\nCOMMIT;\nSELECT 'Super Admin identity, protected role, global Admin grants, and session RPC installed' AS result;\n`
  const file = join(tmpdir(), `zippy-bootstrap-super-admin-${randomBytes(8).toString('hex')}.sql`)
  writeFileSync(file, sql, { mode: 0o600, flag: 'wx' })
  // SQL has no secrets. Keep its pathname off stdout; execution uses the CLI identity.
  cli(['db', 'query', `--remote=${project}`, '--file', file, '--yes'])
  console.log('Bootstrapped protected global Super Admin access in the Admin workspace. Existing RLS, CRM and Partner grants were preserved.')
}

bootstrap().catch(() => {
  console.error('Super Admin bootstrap stopped. No credentials were logged. Inspect the existing identity and migration status before retrying; passwords are never reset automatically.')
  process.exitCode = 1
})
