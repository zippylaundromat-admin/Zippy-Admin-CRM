import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { crmCredentials, demoCredentials } from '../data/demoCredentials'
export type LoginInfo = 'help' | 'privacy' | 'terms'
export function LoginInfoDialog({
  kind,
  onClose,
  fillDemo,
}: {
  kind: LoginInfo
  onClose: () => void
  fillDemo: () => void
}) {
  const title =
    kind === 'help'
      ? 'A little help getting started.'
      : kind === 'privacy'
        ? 'Your privacy, considered.'
        : 'About this preview.'
  return (
    <Dialog title={title} onClose={onClose}>
      <div className="auth-dialog-copy">
        {kind === 'help' ? (
          <>
            <p>
              This is the common sign-in for Zippy Admin and CRM. For a real
              workspace account or password help, contact your workspace
              administrator.
            </p>
            <div className="auth-credentials">
              <strong>Public demo credentials</strong>
              <span>Admin: {demoCredentials.email}</span>
              <span>CRM: {crmCredentials.email}</span>
              <span>Username: {demoCredentials.username}</span>
              <span>Mobile: {demoCredentials.mobile}</span>
              <span>Password: {demoCredentials.password}</span>
            </div>
            <p>
              The selected account opens its own workspace. Username and mobile are Admin aliases. No live account or authenticated session is created.
            </p>
            <Button
              className="auth-submit"
              onClick={() => {
                fillDemo()
                onClose()
              }}
            >
              Use demo credentials
            </Button>
          </>
        ) : kind === 'privacy' ? (
          <>
            <p>
              Sign-in details are checked locally in this browser. No
              credentials are sent to a server, and this preview has no live
              authentication connection.
            </p>
            <p>
              Remember me saves only your sign-in ID on this device after a
              successful demo sign-in. Your password is never saved. Uncheck
              Remember me or clear this site’s storage to remove the saved ID.
            </p>
            <p>
              Please use the public demo credentials instead of a real password.
            </p>
            <Button variant="secondary" onClick={onClose}>
              Got it
            </Button>
          </>
        ) : (
          <>
            <p>
              This page previews the Zippy Laundry Admin + CRM sign-in
              experience. It does not grant access to production operations,
              customer records or real accounts.
            </p>
            <p>
              Sign-in, loading and recovery states are simulated. No reset
              messages are sent, and no backend or Supabase integration is
              connected.
            </p>
            <Button variant="secondary" onClick={onClose}>
              Back to sign in
            </Button>
          </>
        )}
      </div>
    </Dialog>
  )
}
