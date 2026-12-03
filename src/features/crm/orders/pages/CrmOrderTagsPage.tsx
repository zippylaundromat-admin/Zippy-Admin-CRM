import { Navigate, useParams } from 'react-router-dom'

// Retain existing bookmarks without exposing the retired tag workspace.
export function CrmOrderTagsPage() {
  const { id } = useParams()
  return <Navigate to={id ? `/crm/orders/${id}` : '/crm/orders'} replace />
}
