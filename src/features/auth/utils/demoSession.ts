export type Workspace = 'admin' | 'crm'
let workspace: Workspace | null = null
// Compatibility for local workflows; this marker never authorizes server access.
export function setDemoSession(value: Workspace | null) { workspace = value }
export function readDemoSession(): Workspace | null { return workspace }
