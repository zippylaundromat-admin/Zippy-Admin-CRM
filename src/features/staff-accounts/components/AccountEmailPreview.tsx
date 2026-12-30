import { Dialog } from '@/components/admin/AdminDialog'
import { Button } from '@/components/ui/Button'
import { Badge, DetailList } from '@/components/admin/Primitives'
import type { AccountEmail } from '../types'
export function AccountEmailPreview({ email, onClose }: { email: AccountEmail; onClose: () => void }) {
  return <Dialog title="Account email preview" onClose={onClose} className="admin-dialog"><div className="admin-dialog-body">
    <Badge tone="pink">Preview only · no email sent</Badge>
    <DetailList items={[["To", email.to], ['Subject', email.subject]]} />
    <article className="accounts-email"><div className="accounts-email-brand">Zippy<span>LAUNDRY · CRM</span></div><h3>{email.kind === 'Invitation' ? 'Your CRM account is ready.' : email.kind === 'Password reset' ? 'Your password has been updated.' : 'Your account assignments.'}</h3><p>Hello {email.name},</p>
      <DetailList items={[["Sign-in email", email.to], ['Role', email.role], ['Assigned branches', email.branches.join(', ') || 'No active assignments']]} />
      <p>Sign in using the password supplied separately by your administrator. Passwords are never included in this preview.</p>
    </article>
    <div className="admin-form-actions"><Button onClick={onClose}>Close preview</Button></div>
  </div></Dialog>
}
