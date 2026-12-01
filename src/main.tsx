import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/plus-jakarta-sans'
import '@/theme/index.css'
import { App } from '@/app/App'

const root = document.getElementById('root')
if (!root) throw new Error('The application root element is missing.')

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
