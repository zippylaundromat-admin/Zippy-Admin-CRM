import { fileURLToPath, URL } from 'node:url'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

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

export default defineConfig({
  base: '/Zippy-Admin-CRM/',
  plugins: [react(), tailwindcss(), githubPagesFallback()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    // Separate from the customer website's default dev port.
    port: 5174,
    strictPort: true,
  },
  preview: { port: 4174, strictPort: true },
})
