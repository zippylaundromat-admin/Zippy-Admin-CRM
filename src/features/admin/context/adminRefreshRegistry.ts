type AdminRefreshHandler = () => Promise<boolean | void>

const handlers = new Set<AdminRefreshHandler>()

export function registerAdminRefresh(handler: AdminRefreshHandler) {
  handlers.add(handler)
  return () => { handlers.delete(handler) }
}

export async function refreshRegisteredAdminData() {
  const results = await Promise.allSettled([...handlers].map(handler => Promise.resolve().then(handler)))
  return results.every(result => result.status === 'fulfilled' && result.value !== false)
}
