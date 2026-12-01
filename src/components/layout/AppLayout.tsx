import { Outlet } from 'react-router-dom'

export function AppLayout() {
  return (
    <div className="min-h-svh bg-canvas text-ink">
      <a className="skip-link" href="#main-content">Skip to content</a>
      <main id="main-content" tabIndex={-1} className="min-h-svh">
        <Outlet />
      </main>
    </div>
  )
}
