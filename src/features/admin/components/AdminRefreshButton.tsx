import { Icon } from '@/components/ui/Icon'
import { useAdminRefresh } from '../context/AdminRefreshProvider'
import '../styles/admin-refresh.css'

export function AdminRefreshButton() {
  const { refreshing, refresh } = useAdminRefresh()
  return <button type="button" className="admin-refresh-button" onClick={refresh} disabled={refreshing} aria-busy={refreshing} aria-label={refreshing ? 'Refreshing current view' : 'Refresh current view'} title="Refresh current view"><Icon name="refresh" size={17} /><span>{refreshing ? 'Refreshing…' : 'Refresh'}</span></button>
}
