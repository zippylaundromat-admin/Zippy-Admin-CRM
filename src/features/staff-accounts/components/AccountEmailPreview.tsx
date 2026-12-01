import { Dialog } from '@/components/ui/Dialog'
import { Button } from '@/components/ui/Button'
import { Badge, DetailList } from '@/components/admin/Primitives'
import type { AccountEmail } from '../types'
export function AccountEmailPreview({ email, onClose }: { email: AccountEmail; onClose: () => void }) {
  return <Dialog title="Simulated email preview" onClose={onClose} className="admin-dialog"><div className="admin-dialog-body">
    <Badge tone="pink">Preview only · no email sent</Badge>
    <DetailList items={[["To", email.to], ['From', 'Zippy Workspace · no-reply@zippy.demo'], ['Subject', email.subject]]} />
    <article className="accounts-email"><div className="accounts-email-brand">Zippy<span>LAUNDRY · YOUR TEAM WORKSPACE</span></div><h3>{email.kind === 'Invitation' ? 'A fresh start, together.' : email.kind === 'Password reset' ? 'Your demo password is ready.' : 'Your workspace, at a glance.'}</h3><p>Hello {email.name},</p><p>{email.kind === 'Invitation' ? 'Your sample staff account has been created with the following assignments.' : email.kind === 'Password reset' ? 'An administrator has generated a replacement demo password for your sample account.' : 'Here are your current demo account assignments.'}</p>
      <DetailList items={[["Email / username", email.to], ['Role', email.role], ['Workspace', email.workspace], ['Assigned branches', email.branches.join(', ')]]} />
      {email.password ? <div className="accounts-email-password"><span>DEMO PASSWORD</span><code>{email.password}</code><small>Use sample credentials only. This password is shown in this preview and is not saved to browser storage or audit logs.</small></div> : <p className="admin-callout">Passwords are not retained. Use Reset password to generate a new demo credential and its preview.</p>}
      <p>This is a static workspace preview. It does not create a real sign-in account, send email or connect to an authentication service.</p>
    </article>
    <div className="admin-form-actions"><Button onClick={onClose}>Close preview</Button></div>
  </div></Dialog>
}
