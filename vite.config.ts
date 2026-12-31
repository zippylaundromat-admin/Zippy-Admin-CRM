import { fileURLToPath, URL } from 'node:url'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

function developmentAdminAutofill(env: Record<string, string>): Plugin {
  return {
    name: 'localhost-admin-autofill',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url?.split('?')[0] !== `${server.config.base}__dev/admin-credentials`) return next()
        response.setHeader('Cache-Control', 'no-store, max-age=0')
        response.setHeader('Content-Type', 'application/json')
        response.setHeader('X-Content-Type-Options', 'nosniff')
        const host = request.headers.host
        let localHost = false
        try { localHost = !!host && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(`http://${host}`).hostname) } catch { /* Reject invalid hosts. */ }
        const localPeer = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress ?? '')
        if (request.method !== 'GET' || !localHost || !localPeer
          || request.headers['x-zippy-development-autofill'] !== '1'
          || (request.headers.origin && request.headers.origin !== `http://${host}`)) {
          response.statusCode = 403
          response.end(JSON.stringify({ error: 'Local development access only.' }))
          return
        }
        if (env['DEV_ADMIN_EMAIL'] !== 'admin@gmail.com' || !env['DEV_ADMIN_PASSWORD']) {
          response.statusCode = 503
          response.end(JSON.stringify({ error: 'Local development credentials are not configured.' }))
          return
        }
        response.end(JSON.stringify({ email: env['DEV_ADMIN_EMAIL'], password: env['DEV_ADMIN_PASSWORD'] }))
      })
    },
  }
}

// GitHub Pages serves this app entry for direct links that have no physical file.
function githubPagesFallback(): Plugin {
  return {
    name: 'github-pages-spa-fallback',
    apply: 'build',
    writeBundle(options, bundle) {
      const entry = bundle['index.html']
      if (!options.dir || !entry || entry.type !== 'asset') {
        throw new Error('Cannot generate GitHub Pages fallback without index.html.')
      }
      writeFileSync(resolve(options.dir, '404.html'), entry.source)
      writeFileSync(resolve(options.dir, '.nojekyll'), '')
    },
  }
}

export default defineConfig(({ command, mode }) => ({
  base: '/Zippy-Admin-CRM/',
  plugins: [react(), tailwindcss(), githubPagesFallback(),
    ...(command === 'serve' && mode === 'development' ? [developmentAdminAutofill(loadEnv(mode, process.cwd(), 'DEV_ADMIN_'))] : []),
  ],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    // Separate from the customer website's default dev port.
    port: 5174,
    strictPort: true,
  },
  preview: { port: 4174, strictPort: true },
}))
