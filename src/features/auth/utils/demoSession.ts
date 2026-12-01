import type { DemoWorkspace } from '../data/demoCredentials'
let memory: DemoWorkspace | null = null
const key = 'zippy.demo.workspace.v1'
export function setDemoSession(workspace: DemoWorkspace | null) { memory = workspace; try { sessionStorage.removeItem('zippy.demo.crm.profile.v1'); if (workspace) sessionStorage.setItem(key, workspace); else sessionStorage.removeItem(key) } catch { /* Memory-only fallback when storage is unavailable. */ } }
export function readDemoSession(): DemoWorkspace | null { try { const value = sessionStorage.getItem(key); return value === 'crm' || value === 'admin' ? value : memory } catch { return memory } }
