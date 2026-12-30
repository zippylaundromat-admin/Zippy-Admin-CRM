import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
export type LoginInfo = 'help' | 'privacy' | 'terms'
export function LoginInfoDialog({ kind, onClose }: { kind: LoginInfo; onClose: () => void }) {
  return <Dialog title={kind === 'help' ? 'Workspace access' : kind === 'privacy' ? 'Your privacy' : 'Workspace sign-in'} onClose={onClose}><div className="auth-dialog-copy">
    {kind === 'help' ? <p>Sign in with your work email and password. Your administrator creates CRM accounts and assigns branches. Contact your administrator for access or password help.</p> : kind === 'privacy' ? <><p>Credentials are sent securely to Supabase Auth. Your session is stored on this device until you sign out.</p><p>Remember me saves your sign-in email only. Passwords are never saved by the login form or included in account email previews.</p></> : <p>Admin access and CRM branch assignments are verified on the server. CRM access is limited to active assigned branches.</p>}
    <Button variant="secondary" onClick={onClose}>Back to sign in</Button>
  </div></Dialog>
}
