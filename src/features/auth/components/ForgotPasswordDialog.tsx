import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Dialog } from '@/components/ui/Dialog'
import { TextField } from '@/components/ui/TextField'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { validateIdentity } from '../utils/loginValidation'
export function ForgotPasswordDialog({
  initialIdentity,
  onClose,
}: {
  initialIdentity: string
  onClose: () => void
}) {
  const [identity, setIdentity] = useState(initialIdentity)
  const [error, setError] = useState('')
  const [status, setStatus] = useState<'idle' | 'loading' | 'complete'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const result = useRef<HTMLDivElement>(null)
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current)
    },
    [],
  )
  useEffect(() => {
    if (status === 'complete') result.current?.focus()
  }, [status])
  function submit(event: FormEvent) {
    event.preventDefault()
    if (timer.current !== null) return
    const problem = validateIdentity(identity)
    setError(problem)
    if (problem) {
      document.getElementById('recovery-identity')?.focus()
      return
    }
    setStatus('loading')
    timer.current = setTimeout(() => {
      timer.current = null
      setStatus('complete')
    }, 800)
  }
  return (
    <Dialog title="Let’s get you back in." onClose={onClose}>
      {status === 'complete' ? (
        <div
          className="auth-dialog-copy"
          ref={result}
          tabIndex={-1}
          role="status"
        >
          <span className="auth-result-icon">
            <Icon name="check" size={27} />
          </span>
          <h3>Recovery preview ready.</h3>
          <p>
            In the connected workspace, your administrator will help you recover
            access for <strong>{identity.trim()}</strong>.
          </p>
          <p className="auth-demo-notice">
            This is a static demo. No reset link was sent and no password was
            changed.
          </p>
          <Button className="auth-submit" onClick={onClose}>
            Back to sign in
          </Button>
        </div>
      ) : (
        <form
          className="auth-dialog-copy"
          onSubmit={submit}
          noValidate
          aria-busy={status === 'loading'}
        >
          <p>
            Forgotten your password? Start with the sign-in ID you use for your
            workspace.
          </p>
          <TextField
            id="recovery-identity"
            label="Email, username or mobile"
            value={identity}
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={128}
            required
            error={error}
            disabled={status === 'loading'}
            leading={<Icon name="user" size={18} />}
            onChange={(event) => {
              setIdentity(event.target.value)
              setError('')
            }}
          />
          <Button
            type="submit"
            className="auth-submit"
            disabled={status === 'loading'}
          >
            {status === 'loading' ? (
              <>
                <span className="auth-spinner" />
                Preparing preview…
              </>
            ) : (
              'Preview recovery instructions'
            )}
          </Button>
          <p className="auth-demo-notice">
            Demo only. This form does not send messages or change account
            access.
          </p>
        </form>
      )}
    </Dialog>
  )
}
